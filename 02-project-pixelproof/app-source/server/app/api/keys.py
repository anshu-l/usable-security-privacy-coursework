"""POST /v1/keys/replace and GET /v1/keys/{key_id}."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from app.api.creators import verify_pop
from app.core.canonical import KEY_ID_RE
from app.core.otp import OtpError, consume_token
from app.core.sigreq import has_signature_headers
from app.db.conn import transaction
from app.db.queries import (
    DuplicateKey,
    creator_public,
    insert_key,
    key_public,
    revoke_active_keys,
)
from app.deps import (
    Db,
    audit,
    bearer_token,
    enforce,
    ip_limit,
    now_of,
    parse_json,
    require_active_caller,
    verify_signature,
)
from app.errors import ApiError
from app.models import KeyPublicResponse, ReplaceKeyBody, ReplaceKeyResponse

router = APIRouter(prefix="/v1/keys", tags=["keys"])


@router.post(
    "/replace",
    status_code=201,
    response_model=ReplaceKeyResponse,
    dependencies=[Depends(ip_limit("onboard_ip"))],
)
def replace_key(request: Request, conn: Db) -> JSONResponse:
    """Recovery (Bearer recovery token) or voluntary replacement (signed by the
    current key). For the signed form the proof of possession binds to this
    request: its REG line carries sha256(X-PX-Nonce) in place of the token hash."""
    now = now_of(request)
    if "authorization" in request.headers:
        token = bearer_token(request)
        body = parse_json(request, ReplaceKeyBody)
        binding, reason, caller_creator = token, "lost", None
    elif has_signature_headers(request.headers):
        caller = verify_signature(request, conn)
        enforce(request, "signed_key", caller.key_id)
        body = parse_json(request, ReplaceKeyBody)
        binding, reason, caller_creator = caller.nonce, "replaced", caller.creator_id
    else:
        raise ApiError("invalid_token")

    try:
        with transaction(conn):
            if caller_creator is None:
                try:
                    grant = consume_token(conn, binding, "recovery", now)
                except OtpError as exc:
                    raise ApiError("invalid_token") from exc
                row = conn.execute(
                    "SELECT creator_id FROM creators WHERE email_hash = ? AND status = 'active'",
                    (grant.email_hash,),
                ).fetchone()
                if row is None:
                    raise ApiError("invalid_token")
                creator_id = row["creator_id"]
            else:
                require_active_caller(conn, caller)
                creator_id = caller_creator
            public_key = verify_pop(binding, body.public_key, body.pop_signature)
            revoked = revoke_active_keys(conn, creator_id, reason, now)
            key_id = insert_key(conn, creator_id, public_key, now)
            code = conn.execute(
                "SELECT creator_code FROM creators WHERE creator_id = ?", (creator_id,)
            ).fetchone()["creator_code"]
            for old in revoked:
                audit(conn, request, "key_revoked", creator_id, f"{old} {reason}")
            audit(conn, request, "key_registered", creator_id, "replace")
    except DuplicateKey as exc:
        raise ApiError("validation_error", "public_key: already registered") from exc
    return JSONResponse(
        ReplaceKeyResponse(key_id=key_id, creator_code=code, revoked_key_ids=revoked).model_dump(),
        status_code=201,
    )


@router.get(
    "/{key_id}",
    response_model=KeyPublicResponse,
    dependencies=[Depends(ip_limit("key_get_ip"))],
)
def get_key(key_id: str, conn: Db) -> KeyPublicResponse:
    if len(key_id) > 16 or not KEY_ID_RE.match(key_id):
        raise ApiError("not_found")
    row = conn.execute(
        "SELECT k.key_id, k.alg, k.public_key, k.status AS key_status, k.revoked_at,"
        " c.display_mode, c.display_name, c.creator_code, c.status AS creator_status"
        " FROM keys k JOIN creators c ON c.creator_id = k.creator_id WHERE k.key_id = ?",
        (key_id,),
    ).fetchone()
    if row is None:
        raise ApiError("not_found")
    info = key_public(row)
    return KeyPublicResponse(**info.model_dump(), creator=creator_public(row))
