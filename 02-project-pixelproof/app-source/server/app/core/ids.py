"""Identifiers, encodings and Ed25519 verification (spec/CONTRACTS.md sections 1, 3, 7)."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import re
import secrets
import uuid
from datetime import UTC, datetime

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
_B64_STD_RE = re.compile(r"^[A-Za-z0-9+/]*={0,2}\Z")
_ISO_RE = re.compile(r"^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})Z\Z")


def b64decode_strict(s: str, expected_len: int) -> bytes:
    """Standard base64 with padding; rejects anything that would not round-trip."""
    if len(s) % 4 or not _B64_STD_RE.match(s):
        raise ValueError("not standard base64")
    try:
        raw = base64.b64decode(s, validate=True)
    except binascii.Error as exc:
        raise ValueError("not standard base64") from exc
    if len(raw) != expected_len or base64.b64encode(raw).decode() != s:
        raise ValueError("wrong length or non-canonical base64")
    return raw


def b64encode(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def ed25519_verify(public_key: bytes, signature: bytes, message: str) -> bool:
    try:
        Ed25519PublicKey.from_public_bytes(public_key).verify(signature, message.encode("utf-8"))
    except (InvalidSignature, ValueError):
        return False
    return True


def is_valid_ed25519_public_key(public_key: bytes) -> bool:
    try:
        Ed25519PublicKey.from_public_bytes(public_key)
    except ValueError:
        return False
    return True


def crockford_groups(digest: bytes) -> str:
    """All 5-bit groups of `digest`, MSB first, as Crockford base32 (trailing bits dropped)."""
    n = int.from_bytes(digest, "big")
    total_bits = len(digest) * 8
    return "".join(
        CROCKFORD[(n >> (total_bits - 5 * (i + 1))) & 0x1F] for i in range(total_bits // 5)
    )


def creator_code_candidates(public_key: bytes) -> list[str]:
    """First 6 chars of SHA-256(pubkey) in Crockford base32, then the following
    6-char windows, used in order if an earlier one is already taken."""
    chars = crockford_groups(hashlib.sha256(public_key).digest())
    return [chars[i : i + 6] for i in range(0, len(chars) - 5, 6)]


def new_key_id() -> str:
    return "KEY_" + "".join(secrets.choice(CROCKFORD) for _ in range(12))


def new_creator_id() -> str:
    return str(uuid.uuid4())


def new_token() -> str:
    """Onboarding token: 32 random bytes as 64 lowercase hex chars."""
    return secrets.token_hex(32)


def new_otp_id() -> str:
    return secrets.token_urlsafe(16)


def new_otp_code() -> str:
    return f"{secrets.randbelow(10**6):06d}"


def new_request_id() -> str:
    return str(uuid.uuid4())


def hmac_sha256(key: bytes, msg: bytes) -> bytes:
    return hmac.new(key, msg, hashlib.sha256).digest()


def iso(ts: float | int) -> str:
    return datetime.fromtimestamp(int(ts), tz=UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(s: str) -> int:
    """Strict `YYYY-MM-DDThh:mm:ssZ` to Unix seconds; the result formats back to `s`."""
    m = _ISO_RE.match(s)
    if not m:
        raise ValueError("time must look like 2026-10-18T10:42:07Z")
    try:
        dt = datetime(*(int(g) for g in m.groups()), tzinfo=UTC)
    except ValueError as exc:
        raise ValueError("not a valid UTC time") from exc
    return int(dt.timestamp())
