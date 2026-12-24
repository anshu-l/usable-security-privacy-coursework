"""Photo records: create, list own, public lookup, unpublish."""

from __future__ import annotations

import base64
import binascii
import logging
import re
import sqlite3
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse

from app.core.canonical import RecordFields, build_rec_message, is_valid_photo_id
from app.core.ids import b64decode_strict, b64encode, ed25519_verify, iso, parse_iso
from app.core.limits import RateLimited
from app.core.sigreq import Caller
from app.db.conn import transaction
from app.db.queries import creator_public, key_public
from app.deps import (
    Db,
    audit,
    client_rate_key,
    enforce,
    limits_of,
    now_of,
    parse_json,
    require_active_caller,
    signed,
)
from app.errors import ApiError
from app.models import (
    OwnRecordsPage,
    OwnRecordSummary,
    RecordBody,
    RecordCreated,
    RecordPublic,
)

log = logging.getLogger("pxp.records")
router = APIRouter(prefix="/v1/records", tags=["records"])

SIGNED_AT_WINDOW = 600


def _same_payload(row: sqlite3.Row, body: RecordBody, key_id: str) -> bool:
    return (
        row["key_id"] == key_id
        and bytes(row["image_sha256"]).hex() == body.image_sha256
        and row["phash_alg"] == body.phash_alg
        and (bytes(row["phash"]).hex() if row["phash"] is not None else None) == body.phash
        and row["width"] == body.width
        and row["height"] == body.height
        and row["wm_version"] == body.wm_version
        and iso(row["signed_at"]) == body.signed_at
        and bytes(row["signature"]) == b64decode_strict(body.signature, 64)
    )


def _existing_record(
    conn: sqlite3.Connection, body: RecordBody, caller: Caller
) -> JSONResponse | None:
    """200 for a retry of the caller's identical signed payload, photo_exists for
    any other record with this Photo ID, None when the Photo ID is free."""
    existing = conn.execute("SELECT * FROM records WHERE photo_id = ?", (body.photo_id,)).fetchone()
    if existing is None:
        return None
    if _same_payload(existing, body, caller.key_id) and existing["creator_id"] == caller.creator_id:
        return JSONResponse(
            RecordCreated(
                photo_id=existing["photo_id"], received_at=iso(existing["received_at"])
            ).model_dump(),
            status_code=200,
        )
    raise ApiError("photo_exists")


def _near_duplicate(conn: sqlite3.Connection, creator_id: str, phash: str, tau: int) -> bool:
    target = int(phash, 16)
    # Linear scan is fine at v1 scale (thousands of records).
    for row in conn.execute(
        "SELECT phash FROM records WHERE status = 'active' AND phash IS NOT NULL"
        " AND creator_id <> ?",
        (creator_id,),
    ):
        if (int.from_bytes(bytes(row["phash"]), "big") ^ target).bit_count() <= tau:
            return True
    return False


@router.post("", status_code=201, response_model=RecordCreated)
def create_record(
    request: Request,
    conn: Db,
    caller: Annotated[Caller, Depends(signed("records_post_key"))],
) -> JSONResponse:
    body = parse_json(request, RecordBody)
    now = now_of(request)

    # Fast path for retries; repeated inside the write transaction below, because a
    # retry can pass this check while the first attempt is still being inserted.
    replay = _existing_record(conn, body, caller)
    if replay is not None:
        return replay

    signed_at = parse_iso(body.signed_at)
    if abs(signed_at - now) > SIGNED_AT_WINDOW:
        raise ApiError("validation_error", "signed_at: more than 10 minutes from server time")

    fields = RecordFields(
        photo_id=body.photo_id,
        image_sha256=body.image_sha256,
        phash_alg=body.phash_alg,
        phash=body.phash,
        width=body.width,
        height=body.height,
        wm_version=body.wm_version,
        signed_at=body.signed_at,
        key_id=caller.key_id,
    )
    signature = b64decode_strict(body.signature, 64)
    if not ed25519_verify(caller.public_key, signature, build_rec_message(fields)):
        raise ApiError("invalid_signature", "Record signature failed.")

    image_sha = bytes.fromhex(body.image_sha256)
    tau = request.app.state.settings.dhash_tau
    try:
        with transaction(conn):
            replay = _existing_record(conn, body, caller)
            if replay is not None:
                return replay
            if conn.execute(
                "SELECT 1 FROM records WHERE image_sha256 = ?", (image_sha,)
            ).fetchone():
                raise ApiError("hash_exists")
            if body.phash is not None and _near_duplicate(conn, caller.creator_id, body.phash, tau):
                raise ApiError("already_protected")
            conn.execute(
                "INSERT INTO records (photo_id, creator_id, key_id, image_sha256, phash_alg, phash,"
                " width, height, wm_version, signed_at, received_at, signature, status)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')",
                (
                    body.photo_id,
                    caller.creator_id,
                    caller.key_id,
                    image_sha,
                    body.phash_alg,
                    bytes.fromhex(body.phash) if body.phash is not None else None,
                    body.width,
                    body.height,
                    body.wm_version,
                    signed_at,
                    now,
                    signature,
                ),
            )
            audit(conn, request, "record_created", caller.creator_id)
    except sqlite3.IntegrityError as exc:
        # Lost a race with a concurrent insert, or the key was revoked meanwhile.
        msg = str(exc)
        if "records.photo_id" in msg:
            raise ApiError("photo_exists") from exc
        if "records.image_sha256" in msg:
            raise ApiError("hash_exists") from exc
        if "key must be active" in msg:
            raise ApiError("key_revoked") from exc
        raise
    return JSONResponse(
        RecordCreated(photo_id=body.photo_id, received_at=iso(now)).model_dump(), status_code=201
    )


def _encode_cursor(received_at: int, rowid: int) -> str:
    return base64.urlsafe_b64encode(f"{received_at}.{rowid}".encode()).decode().rstrip("=")


_CURSOR_RE = re.compile(r"^([0-9]{1,19})\.([0-9]{1,19})\Z")
_SQLITE_INT_MAX = 2**63 - 1


def _decode_cursor(cursor: str) -> tuple[int, int]:
    # Strict shape and range: Python's int() accepts "1_0", " 7" and numbers
    # SQLite cannot bind (OverflowError -> 500).
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode("ascii")
    except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
        raise ApiError("validation_error", "cursor: not valid") from exc
    m = _CURSOR_RE.match(raw)
    if not m or max(int(m.group(1)), int(m.group(2))) > _SQLITE_INT_MAX:
        raise ApiError("validation_error", "cursor: not valid")
    return int(m.group(1)), int(m.group(2))


_LIST_COLUMNS = "SELECT rowid, photo_id, image_sha256, width, height, received_at, status"
_LIST_SQL = (
    _LIST_COLUMNS + " FROM records WHERE creator_id = ?"
    " ORDER BY received_at DESC, rowid DESC LIMIT ?"
)
_LIST_AFTER_SQL = (
    _LIST_COLUMNS + " FROM records WHERE creator_id = ?"
    " AND (received_at < ? OR (received_at = ? AND rowid < ?))"
    " ORDER BY received_at DESC, rowid DESC LIMIT ?"
)


@router.get("", response_model=OwnRecordsPage)
def list_records(
    conn: Db,
    caller: Annotated[Caller, Depends(signed())],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
) -> OwnRecordsPage:
    if cursor:
        received_at, rowid = _decode_cursor(cursor)
        rows = conn.execute(
            _LIST_AFTER_SQL, (caller.creator_id, received_at, received_at, rowid, limit + 1)
        ).fetchall()
    else:
        rows = conn.execute(_LIST_SQL, (caller.creator_id, limit + 1)).fetchall()
    items = [
        OwnRecordSummary(
            photo_id=r["photo_id"],
            image_sha256=bytes(r["image_sha256"]).hex(),
            width=r["width"],
            height=r["height"],
            received_at=iso(r["received_at"]),
            status=r["status"],
        )
        for r in rows[:limit]
    ]
    next_cursor = None
    if len(rows) > limit:
        last = rows[limit - 1]
        next_cursor = _encode_cursor(int(last["received_at"]), int(last["rowid"]))
    return OwnRecordsPage(items=items, next_cursor=next_cursor)


def _lookup_guard(request: Request) -> str:
    ip = client_rate_key(request)
    try:
        limits_of(request).check_miss_block(ip)
    except RateLimited as exc:
        raise ApiError("rate_limited", retry_after=exc.retry_after) from exc
    enforce(request, "record_get_ip", ip)
    return ip


@router.get("/{photo_id}", response_model=RecordPublic)
def get_record(
    photo_id: str, request: Request, conn: Db, ip: Annotated[str, Depends(_lookup_guard)]
) -> RecordPublic:
    row = None
    if len(photo_id) == 16 and is_valid_photo_id(photo_id):
        row = conn.execute(
            "SELECT r.*, k.alg, k.public_key, k.status AS key_status, k.revoked_at,"
            " c.display_mode, c.display_name, c.creator_code, c.status AS creator_status"
            " FROM records r JOIN keys k ON k.key_id = r.key_id"
            " JOIN creators c ON c.creator_id = r.creator_id"
            " WHERE r.photo_id = ? AND r.status = 'active'",
            (photo_id,),
        ).fetchone()
    if row is None:
        # Unknown, unpublished and malformed IDs all look the same.
        limits_of(request).record_miss(ip)
        raise ApiError("not_found")
    return RecordPublic(
        photo_id=row["photo_id"],
        image_sha256=bytes(row["image_sha256"]).hex(),
        phash_alg=row["phash_alg"],
        phash=bytes(row["phash"]).hex() if row["phash"] is not None else None,
        width=row["width"],
        height=row["height"],
        wm_version=row["wm_version"],
        signed_at=iso(row["signed_at"]),
        signature=b64encode(bytes(row["signature"])),
        received_at=iso(row["received_at"]),
        key=key_public(row),
        creator=creator_public(row),
    )


@router.delete("/{photo_id}", status_code=204)
def unpublish_record(
    photo_id: str,
    request: Request,
    conn: Db,
    caller: Annotated[Caller, Depends(signed())],
) -> Response:
    if not is_valid_photo_id(photo_id):
        raise ApiError("not_found")
    with transaction(conn):
        require_active_caller(conn, caller)
        row = conn.execute(
            "SELECT status FROM records WHERE photo_id = ? AND creator_id = ?",
            (photo_id, caller.creator_id),
        ).fetchone()
        if row is None:
            raise ApiError("not_found")
        if row["status"] == "active":
            conn.execute(
                "UPDATE records SET status = 'unpublished'"
                " WHERE photo_id = ? AND status = 'active'",
                (photo_id,),
            )
            audit(conn, request, "record_unpublished", caller.creator_id)
    return Response(status_code=204)
