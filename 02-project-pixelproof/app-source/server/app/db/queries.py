"""Shared parameterised queries."""

from __future__ import annotations

import sqlite3

from app.core.ids import b64encode, creator_code_candidates, iso, new_key_id
from app.models import CreatorPublic, PublicKeyInfo


class DuplicateKey(Exception):
    """The public key is already registered."""


def creator_public(row: sqlite3.Row) -> CreatorPublic:
    named = row["display_mode"] == "named" and row["creator_status"] == "active"
    return CreatorPublic(
        display_mode="named" if named else "hidden",
        display_name=row["display_name"] if named else None,
        creator_code=row["creator_code"],
    )


def key_public(row: sqlite3.Row) -> PublicKeyInfo:
    return PublicKeyInfo(
        key_id=row["key_id"],
        alg=row["alg"],
        public_key=b64encode(bytes(row["public_key"])),
        status=row["key_status"],
        revoked_at=iso(row["revoked_at"]) if row["revoked_at"] is not None else None,
    )


def free_creator_code(conn: sqlite3.Connection, public_key: bytes) -> str:
    for code in creator_code_candidates(public_key):
        if (
            conn.execute("SELECT 1 FROM creators WHERE creator_code = ?", (code,)).fetchone()
            is None
        ):
            return code
    raise RuntimeError("no free creator code window")  # 8 windows; practically unreachable


def insert_key(conn: sqlite3.Connection, creator_id: str, public_key: bytes, now: int) -> str:
    if conn.execute("SELECT 1 FROM keys WHERE public_key = ?", (public_key,)).fetchone():
        raise DuplicateKey
    for _ in range(5):
        key_id = new_key_id()
        try:
            conn.execute(
                "INSERT INTO keys (key_id, creator_id, alg, public_key, status, created_at)"
                " VALUES (?, ?, 'ed25519', ?, 'active', ?)",
                (key_id, creator_id, public_key, now),
            )
            return key_id
        except sqlite3.IntegrityError:
            # Only a key_id collision can land here (public key checked above).
            continue
    raise RuntimeError("could not allocate a key id")


def revoke_active_keys(
    conn: sqlite3.Connection, creator_id: str, reason: str, now: int
) -> list[str]:
    ids = [
        r["key_id"]
        for r in conn.execute(
            "SELECT key_id FROM keys WHERE creator_id = ? AND status = 'active' ORDER BY key_id",
            (creator_id,),
        )
    ]
    conn.execute(
        "UPDATE keys SET status = 'revoked', revoked_at = ?, revoke_reason = ?"
        " WHERE creator_id = ? AND status = 'active'",
        (now, reason, creator_id),
    )
    return ids
