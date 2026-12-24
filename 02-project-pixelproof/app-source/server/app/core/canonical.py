"""Canonical messages (spec/CONTRACTS.md section 2).

Mirrors packages/proto/src/canonical.ts byte for byte; spec/vectors/canonical.json
pins both sides.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from urllib.parse import quote, unquote

PHOTO_ID_RE = re.compile(r"^[0-9a-f]{16}\Z")
SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}\Z")
PHASH_HEX_RE = re.compile(r"^[0-9a-f]{16}\Z")
KEY_ID_RE = re.compile(r"^KEY_[0-9A-HJKMNP-TV-Z]{12}\Z")
SIGNED_AT_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\Z")

EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()
_INVALID_PHOTO_IDS = frozenset({"0" * 16, "f" * 16})
# Same set JS encodeURIComponent leaves alone.
_QUERY_SAFE = "-_.!~*'()"


class CanonicalError(ValueError):
    """Input cannot be turned into a canonical message."""


def is_valid_photo_id(photo_id: str) -> bool:
    return bool(PHOTO_ID_RE.match(photo_id)) and photo_id not in _INVALID_PHOTO_IDS


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build_reg_message(token_sha256_hex: str, public_key_b64: str) -> str:
    return "\n".join(("PXP1-REG", token_sha256_hex, public_key_b64))


_PCT_RE = re.compile(r"%(?![0-9A-Fa-f]{2})")


def _decode_component(s: str) -> str:
    # JS decodeURIComponent throws on a stray '%' or invalid UTF-8; reject the
    # same inputs so both sides can never disagree silently.
    s = s.replace("+", " ")
    if _PCT_RE.search(s):
        raise CanonicalError("malformed percent escape")
    try:
        return unquote(s, encoding="utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise CanonicalError("malformed percent escape") from exc


def _encode_component(s: str) -> str:
    try:
        return quote(s, safe=_QUERY_SAFE, encoding="utf-8", errors="strict")
    except UnicodeEncodeError as exc:
        raise CanonicalError("unencodable query") from exc


def canonical_query(query: str) -> str:
    q = query[1:] if query.startswith("?") else query
    if not q:
        return ""
    pairs: list[tuple[str, str]] = []
    for part in q.split("&"):
        if part == "":
            continue
        k, _, v = part.partition("=")
        pairs.append(
            (_encode_component(_decode_component(k)), _encode_component(_decode_component(v)))
        )
    # After encoding everything is ASCII, so code-point order equals byte order.
    pairs.sort()
    return "&".join(f"{k}={v}" for k, v in pairs)


def build_req_message(
    method: str,
    path: str,
    query: str,
    timestamp: str,
    nonce: str,
    body_sha256_hex: str,
) -> str:
    return "\n".join(
        (
            "PXP1-REQ",
            method.upper(),
            path,
            canonical_query(query),
            timestamp,
            nonce,
            body_sha256_hex,
        )
    )


@dataclass(frozen=True)
class RecordFields:
    photo_id: str
    image_sha256: str
    phash_alg: str | None
    phash: str | None
    width: int
    height: int
    wm_version: int
    signed_at: str
    key_id: str


def build_rec_message(r: RecordFields) -> str:
    phash = f"{r.phash_alg}:{r.phash}" if r.phash_alg and r.phash else "-"
    return "\n".join(
        (
            "PXP1-REC",
            r.photo_id,
            r.image_sha256,
            phash,
            f"{r.width}x{r.height}",
            str(r.wm_version),
            r.signed_at,
            r.key_id,
        )
    )
