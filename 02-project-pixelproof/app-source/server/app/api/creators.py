"""POST /v1/creators and /v1/creators/me."""

from __future__ import annotations

import sqlite3
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse

from app.core.canonical import build_reg_message, sha256_hex
from app.core.ids import (
    b64decode_strict,
    ed25519_verify,
    is_valid_ed25519_public_key,
    iso,
    new_creator_id,
)
from app.core.otp import OtpError, consume_token
from app.core.sigreq import Caller
from app.db.conn import transaction
from app.db.queries import DuplicateKey, free_creator_code, insert_key, revoke_active_keys
from app.deps import (
    Db,
    audit,
    bearer_token,
    ip_limit,
    now_of,
    parse_json,
    require_active_caller,
    signed,
)
from app.errors import ApiError
from app.models import (
    CreateCreatorBody,
    CreateCreatorResponse,
    CreatorKeyInfo,
    CreatorMe,
    PatchCreatorBody,
)

router = APIRouter(prefix="/v1/creators", tags=["creators"])

SignedCaller = Annotated[Caller, Depends(signed())]


def verify_pop(token_or_binding: str, public_key_b64: str, pop_signature_b64: str) -> bytes:
    """Proof of possession over PXP1-REG; returns the raw public key."""
    public_key = b64decode_strict(public_key_b64, 32)
    if not is_valid_ed25519_public_key(public_key):
        raise ApiError("validation_error", "public_key: not a valid Ed25519 key")
    message = build_reg_message(sha256_hex(token_or_binding.encode("ascii")), public_key_b64)
    if not ed25519_verify(public_key, b64decode_strict(pop_signature_b64, 64), message):
        raise ApiError("invalid_signature", "Proof of possession failed.")
    return public_key


@router.post(
    "",
    status_code=201,
    response_model=CreateCreatorResponse,
    dependencies=[Depends(ip_limit("onboard_ip"))],
)
def create_creator(request: Request, conn: Db) -> JSONResponse:
    token = bearer_token(request)
    body = parse_json(request, CreateCreatorBody)
    now = now_of(request)
    try:
        with transaction(conn):
            try:
                grant = consume_token(conn, token, "register", now)
            except OtpError as exc:
                raise ApiError("invalid_token") from exc
            public_key = verify_pop(token, body.public_key, body.pop_signature)
            if conn.execute(
                "SELECT 1 FROM creators WHERE email_hash = ?", (grant.email_hash,)
            ).fetchone():
                # The address registered after this token was issued.
                raise ApiError("invalid_token")
            creator_id = new_creator_id()
            code = free_creator_code(conn, public_key)
            conn.execute(
                "INSERT INTO creators (creator_id, email_hash, email_hint, creator_code,"
                " display_mode, display_name, status, created_at, updated_at)"
                " VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)",
                (
                    creator_id,
                    grant.email_hash,
                    grant.email_hint,
                    code,
                    body.display_mode,
                    body.display_name,
                    now,
                    now,
                ),
            )
            key_id = insert_key(conn, creator_id, public_key, now)
            audit(conn, request, "key_registered", creator_id, "register")
    except DuplicateKey as exc:
        raise ApiError("validation_error", "public_key: already registered") from exc
    return JSONResponse(
        CreateCreatorResponse(key_id=key_id, creator_code=code).model_dump(), status_code=201
    )


def _me(conn: sqlite3.Connection, caller: Caller) -> CreatorMe:
    row = conn.execute(
        "SELECT c.display_mode, c.display_name, c.creator_code, c.email_hint,"
        " k.key_id, k.alg, k.status, k.created_at,"
        " (SELECT count(*) FROM records r WHERE r.creator_id = c.creator_id"
        "   AND r.status = 'active') AS record_count"
        " FROM creators c JOIN keys k ON k.key_id = ? WHERE c.creator_id = ?",
        (caller.key_id, caller.creator_id),
    ).fetchone()
    return CreatorMe(
        display_mode=row["display_mode"],
        display_name=row["display_name"],
        creator_code=row["creator_code"],
        email_hint=row["email_hint"],
        key=CreatorKeyInfo(
            key_id=row["key_id"],
            alg=row["alg"],
            status=row["status"],
            created_at=iso(row["created_at"]),
        ),
        record_count=int(row["record_count"]),
    )


@router.get("/me", response_model=CreatorMe)
def get_me(conn: Db, caller: SignedCaller) -> CreatorMe:
    return _me(conn, caller)


@router.patch("/me", response_model=CreatorMe)
def patch_me(request: Request, conn: Db, caller: SignedCaller) -> CreatorMe:
    body = parse_json(request, PatchCreatorBody)
    with transaction(conn):
        require_active_caller(conn, caller)
        conn.execute(
            "UPDATE creators SET display_mode = ?, display_name = ?, updated_at = ?"
            " WHERE creator_id = ? AND status = 'active'",
            (body.display_mode, body.display_name, now_of(request), caller.creator_id),
        )
    return _me(conn, caller)


@router.delete("/me", status_code=204)
def delete_me(request: Request, conn: Db, caller: SignedCaller) -> Response:
    now = now_of(request)
    with transaction(conn):
        require_active_caller(conn, caller)
        # Challenges, tokens and lock rows carry the same email hash for up to 24 h;
        # unlink them so deletion leaves nothing that links back to the address.
        # Challenges are unlinked, not deleted: they are the global send count, and
        # request -> verify -> sign up -> delete would otherwise mail past the cap.
        eh = conn.execute(
            "SELECT email_hash FROM creators WHERE creator_id = ?", (caller.creator_id,)
        ).fetchone()["email_hash"]
        if eh is not None:
            conn.execute(
                "UPDATE otp_challenges SET email_hash = randomblob(32), email_hint = ''"
                " WHERE email_hash = ?",
                (eh,),
            )
            conn.execute("DELETE FROM onboarding_tokens WHERE email_hash = ?", (eh,))
            conn.execute("DELETE FROM email_locks WHERE email_hash = ?", (eh,))
        conn.execute(
            "UPDATE records SET status = 'unpublished' WHERE creator_id = ? AND status = 'active'",
            (caller.creator_id,),
        )
        revoked = revoke_active_keys(conn, caller.creator_id, "deleted", now)
        conn.execute(
            "UPDATE creators SET email_hash = NULL, email_hint = '', display_mode = 'hidden',"
            " display_name = NULL, status = 'deleted', updated_at = ? WHERE creator_id = ?",
            (now, caller.creator_id),
        )
        for key_id in revoked:
            audit(conn, request, "key_revoked", caller.creator_id, f"{key_id} deleted")
        audit(conn, request, "account_deleted", caller.creator_id)
    return Response(status_code=204)
