"""Device-signed requests (docs/PRD.md section 12, spec/CONTRACTS.md section 2.2).

Checks run in the PRD order and stop at the first failure. The nonce INSERT runs
after the signature check, so unsigned noise cannot fill the nonce table.
"""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Mapping
from dataclasses import dataclass

from app.core.canonical import KEY_ID_RE, CanonicalError, build_req_message, sha256_hex
from app.core.ids import b64decode_strict, ed25519_verify

MAX_SKEW = 120
_TS_RE = re.compile(r"^[0-9]{1,12}\Z")
_NONCE_RE = re.compile(r"^[A-Za-z0-9_-]{22}\Z")

H_KEY = "x-px-key-id"
H_TS = "x-px-timestamp"
H_NONCE = "x-px-nonce"
H_SIG = "x-px-signature"
SIGNED_HEADERS = (H_KEY, H_TS, H_NONCE, H_SIG)


class SigError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Caller:
    key_id: str
    creator_id: str
    public_key: bytes
    nonce: str


def has_signature_headers(headers: Mapping[str, str]) -> bool:
    return any(h in headers for h in SIGNED_HEADERS)


def verify_signed_request(
    conn: sqlite3.Connection,
    *,
    headers: Mapping[str, str],
    method: str,
    raw_path: str,
    query: str,
    body: bytes,
    now: int,
) -> Caller:
    # 1. Headers present and within size limits.
    key_id = headers.get(H_KEY, "")
    ts = headers.get(H_TS, "")
    nonce = headers.get(H_NONCE, "")
    sig_b64 = headers.get(H_SIG, "")
    if not (KEY_ID_RE.match(key_id) and _TS_RE.match(ts) and _NONCE_RE.match(nonce)):
        raise SigError("invalid_signature")
    if len(sig_b64) != 88:
        raise SigError("invalid_signature")
    try:
        signature = b64decode_strict(sig_b64, 64)
    except ValueError as exc:
        raise SigError("invalid_signature") from exc

    # 2. Key exists.
    row = conn.execute(
        "SELECT k.key_id, k.creator_id, k.public_key, k.status, c.status AS creator_status"
        " FROM keys k JOIN creators c ON c.creator_id = k.creator_id WHERE k.key_id = ?",
        (key_id,),
    ).fetchone()
    if row is None:
        raise SigError("unknown_key")

    # 3. Timestamp within the skew window.
    if abs(now - int(ts)) > MAX_SKEW:
        raise SigError("stale_timestamp")

    # 4. Signature over the canonical request.
    try:
        message = build_req_message(method, raw_path, query, ts, nonce, sha256_hex(body))
    except CanonicalError as exc:
        raise SigError("invalid_signature") from exc
    public_key = bytes(row["public_key"])
    if not ed25519_verify(public_key, signature, message):
        raise SigError("invalid_signature")

    # 5. Nonce unused: the INSERT is the check.
    try:
        conn.execute(
            "INSERT INTO request_nonces (key_id, nonce, seen_at) VALUES (?, ?, ?)",
            (key_id, nonce, now),
        )
    except sqlite3.IntegrityError as exc:
        raise SigError("replayed_nonce") from exc

    # 6. Key active and account not deleted.
    if row["status"] != "active" or row["creator_status"] != "active":
        raise SigError("key_revoked")

    return Caller(key_id=key_id, creator_id=row["creator_id"], public_key=public_key, nonce=nonce)
