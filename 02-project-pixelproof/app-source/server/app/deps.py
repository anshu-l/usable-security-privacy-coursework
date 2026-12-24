"""Request-scoped dependencies: DB connection, clock, client IP, rate limits,
JSON body parsing and the device-signature check."""

from __future__ import annotations

import ipaddress
import re
import sqlite3
from collections.abc import Callable, Iterator
from typing import Annotated

from fastapi import Depends, Request
from pydantic import BaseModel, ValidationError

from app.config import Settings
from app.core.limits import RateLimited, RateLimits
from app.core.logging import ip_hash
from app.core.sigreq import Caller, SigError, verify_signed_request
from app.db.conn import connect
from app.errors import ApiError, request_id_of
from app.middleware import BODY_SCOPE_KEY

_LOOPBACK = {"127.0.0.1", "::1"}


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def now_of(request: Request) -> int:
    return int(request.app.state.clock())


def get_db(request: Request) -> Iterator[sqlite3.Connection]:
    conn = connect(request.app.state.settings.db_path)
    try:
        yield conn
    finally:
        conn.close()


Db = Annotated[sqlite3.Connection, Depends(get_db)]


def _canonical_ip(text: str) -> str | None:
    try:
        ip = ipaddress.ip_address(text)
    except ValueError:
        return None
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped  # ::ffff:a.b.c.d is the IPv4 client a.b.c.d
    return str(ip)


def client_ip(request: Request) -> str:
    """X-Forwarded-For is honoured only when the peer is Caddy on loopback; the
    rightmost entry is the address Caddy itself saw."""
    raw_peer = request.client.host if request.client else ""
    peer = _canonical_ip(raw_peer) or raw_peer
    if peer in _LOOPBACK:
        xff = request.headers.get("x-forwarded-for", "")
        if xff:
            return _canonical_ip(xff.split(",")[-1].strip()) or peer
    return peer or "unknown"


def rate_key(ip: str) -> str:
    """The key per-IP limits count against. One IPv6 host normally owns a whole
    /64 and can rotate through it freely, so IPv6 is limited per /64."""
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    if isinstance(addr, ipaddress.IPv6Address) and not addr.is_loopback:
        return str(ipaddress.IPv6Network((addr, 64), strict=False))
    return ip


def client_rate_key(request: Request) -> str:
    return rate_key(client_ip(request))


def client_ip_hash(request: Request) -> str:
    s: Settings = request.app.state.settings
    return ip_hash(s.ip_hash_salt, client_ip(request), request.app.state.clock())


def limits_of(request: Request) -> RateLimits:
    return request.app.state.limits


def enforce(request: Request, group: str, key: str) -> None:
    try:
        limits_of(request).hit(group, key)
    except RateLimited as exc:
        raise ApiError("rate_limited", retry_after=exc.retry_after) from exc


def ip_limit(group: str) -> Callable[[Request], None]:
    def dep(request: Request) -> None:
        enforce(request, group, client_rate_key(request))

    dep.__name__ = f"ip_limit_{group}"
    return dep


def global_ip_limit(request: Request) -> None:
    enforce(request, "everything", client_rate_key(request))


def raw_body(request: Request) -> bytes:
    return request.scope.get(BODY_SCOPE_KEY, b"")


def parse_json[M: BaseModel](request: Request, model: type[M]) -> M:
    ctype = request.headers.get("content-type", "")
    if ctype.split(";")[0].strip().lower() != "application/json":
        raise ApiError("unsupported_media_type")
    body = raw_body(request)
    try:
        return model.model_validate_json(body, strict=True)
    except ValidationError as exc:
        raise ApiError("validation_error", _pydantic_detail(exc)) from exc


_FIELD_NAME_RE = re.compile(r"^[a-z_]{1,32}\Z")


def _pydantic_detail(exc: ValidationError) -> str:
    # Never include the input value: it might be an email address or a code. An
    # unknown field's *name* is input too ({"+919876543210": 1}), so it is named
    # only when it looks like an API field name.
    parts = []
    for err in exc.errors(include_input=False, include_url=False)[:5]:
        loc_parts = [str(x) for x in err.get("loc", ())]
        if err.get("type") == "extra_forbidden" and not (
            loc_parts and _FIELD_NAME_RE.match(loc_parts[-1])
        ):
            loc_parts = [*loc_parts[:-1], "<unknown field>"]
        loc = ".".join(loc_parts) or "body"
        parts.append(f"{loc}: {err.get('msg', 'invalid')}")
    return "; ".join(parts) or "Request is not valid."


def bearer_token(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    scheme, _, token = auth.partition(" ")
    token = token.strip()
    if (
        scheme.lower() != "bearer"
        or len(token) != 64
        or not all(c in "0123456789abcdef" for c in token)
    ):
        raise ApiError("invalid_token")
    return token


def _raw_path(request: Request) -> str:
    raw = request.scope.get("raw_path")
    if raw:
        return raw.decode("latin-1").split("?", 1)[0]
    return request.scope["path"]


def verify_signature(request: Request, conn: sqlite3.Connection) -> Caller:
    try:
        return verify_signed_request(
            conn,
            headers=request.headers,
            method=request.method,
            raw_path=_raw_path(request),
            query=request.scope.get("query_string", b"").decode("latin-1"),
            body=raw_body(request),
            now=now_of(request),
        )
    except SigError as exc:
        raise ApiError(exc.code) from exc


def signed(group: str = "signed_key") -> Callable[..., Caller]:
    """Dependency factory: verify the device signature, then apply the per-key limit."""

    def dep(request: Request, conn: Db) -> Caller:
        caller = verify_signature(request, conn)
        enforce(request, group, caller.key_id)
        request.scope["pxp.creator_id"] = caller.creator_id
        return caller

    dep.__name__ = f"signed_{group}"
    return dep


def require_active_caller(conn: sqlite3.Connection, caller: Caller) -> None:
    """Re-check the caller's key inside the write transaction. The signature check
    ran before BEGIN IMMEDIATE, so a concurrent recovery or replacement may have
    revoked the key since; a revoked key must never act."""
    row = conn.execute(
        "SELECT k.status, c.status AS creator_status FROM keys k"
        " JOIN creators c ON c.creator_id = k.creator_id WHERE k.key_id = ?",
        (caller.key_id,),
    ).fetchone()
    if row is None or row["status"] != "active" or row["creator_status"] != "active":
        raise ApiError("key_revoked")


def audit(
    conn: sqlite3.Connection,
    request: Request | None,
    event: str,
    creator_id: str | None = None,
    detail: str | None = None,
    *,
    now: int | None = None,
) -> None:
    conn.execute(
        "INSERT INTO audit_log (ts, event, creator_id, ip_hash, request_id, detail)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (
            now if now is not None else (now_of(request) if request else 0),
            event,
            creator_id,
            client_ip_hash(request) if request else None,
            request_id_of(request) if request else None,
            detail,
        ),
    )
