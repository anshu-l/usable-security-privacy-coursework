"""Test helpers: a fake clock, a signing device and onboarding shortcuts."""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import sqlite3
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from app.core.canonical import RecordFields, build_rec_message, build_reg_message, build_req_message

VECTORS = Path(__file__).resolve().parents[2] / "spec" / "vectors"
CRYPTO = json.loads((VECTORS / "crypto.json").read_text())
CANONICAL = json.loads((VECTORS / "canonical.json").read_text())
SEED = bytes.fromhex(CRYPTO["seed_hex"])

# 2026-10-18T10:42:00Z, close to the vector signed_at.
T0 = 1792320120


class FakeClock:
    def __init__(self, now: float = T0) -> None:
        self.now = float(now)

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


@dataclass
class Device:
    sk: Ed25519PrivateKey = field(default_factory=Ed25519PrivateKey.generate)
    key_id: str | None = None
    clock: FakeClock | None = None

    @classmethod
    def from_seed(cls, seed: bytes = SEED) -> Device:
        return cls(sk=Ed25519PrivateKey.from_private_bytes(seed))

    @property
    def public_raw(self) -> bytes:
        return self.sk.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)

    @property
    def public_b64(self) -> str:
        return b64(self.public_raw)

    def sign(self, message: str) -> str:
        return b64(self.sk.sign(message.encode()))

    def pop(self, binding: str) -> str:
        token_sha = hashlib.sha256(binding.encode()).hexdigest()
        return self.sign(build_reg_message(token_sha, self.public_b64))

    def headers(
        self,
        method: str,
        url: str,
        body: bytes = b"",
        *,
        ts: int | None = None,
        nonce: str | None = None,
        key_id: str | None = None,
    ) -> dict[str, str]:
        parts = urlsplit(url)
        ts_s = str(ts if ts is not None else int(self.clock() if self.clock else T0))
        nonce = nonce or base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("=")
        msg = build_req_message(
            method, parts.path, parts.query, ts_s, nonce, hashlib.sha256(body).hexdigest()
        )
        h = {
            "X-PX-Key-Id": key_id or self.key_id or "",
            "X-PX-Timestamp": ts_s,
            "X-PX-Nonce": nonce,
            "X-PX-Signature": self.sign(msg),
        }
        if body:
            h["Content-Type"] = "application/json"
        return h

    def record(
        self, *, sign_key_id: str | None = None, signature: str | None = None, **over: Any
    ) -> dict[str, Any]:
        fields: dict[str, Any] = {
            "photo_id": secrets.token_hex(8),
            "image_sha256": secrets.token_hex(32),
            "phash_alg": "dhash64",
            "phash": secrets.token_hex(8),
            "width": 1600,
            "height": 1200,
            "wm_version": 1,
            "signed_at": _iso(self.clock() if self.clock else T0),
        }
        fields.update(over)
        rf = RecordFields(**fields, key_id=sign_key_id or self.key_id or "")
        fields["signature"] = signature or self.sign(build_rec_message(rf))
        return fields


def _iso(ts: float) -> str:
    from app.core.ids import iso

    return iso(ts)


def dumps(obj: Any) -> bytes:
    return json.dumps(obj, separators=(",", ":")).encode()


def last_code(db_path: str) -> str:
    conn = sqlite3.connect(db_path)
    try:
        return conn.execute("SELECT code FROM mock_mail ORDER BY id DESC LIMIT 1").fetchone()[0]
    finally:
        conn.close()


def request_otp(client: Any, email: str, **kw: Any) -> Any:
    return client.post("/v1/otp/request", json={"email": email}, **kw)


def get_token(client: Any, db_path: str, email: str) -> dict[str, Any]:
    r = request_otp(client, email)
    assert r.status_code == 202, r.text
    code = last_code(db_path)
    r = client.post("/v1/otp/verify", json={"otp_id": r.json()["otp_id"], "code": code})
    assert r.status_code == 200, r.text
    return r.json()


def register(
    client: Any,
    db_path: str,
    device: Device,
    email: str = "kabir.mehta@iiitd.ac.in",
    name: str | None = "Kabir Mehta",
) -> dict[str, Any]:
    tok = get_token(client, db_path, email)
    assert tok["purpose"] == "register"
    body = {
        "alg": "ed25519",
        "public_key": device.public_b64,
        "pop_signature": device.pop(tok["onboarding_token"]),
        "display_mode": "named" if name else "hidden",
        "display_name": name,
    }
    r = client.post(
        "/v1/creators",
        json=body,
        headers={"Authorization": f"Bearer {tok['onboarding_token']}"},
    )
    assert r.status_code == 201, r.text
    device.key_id = r.json()["key_id"]
    return r.json()


def signed(client: Any, device: Device, method: str, url: str, body: Any = None, **kw: Any) -> Any:
    raw = dumps(body) if body is not None else b""
    headers = device.headers(method, url, raw, **kw)
    return client.request(method, url, content=raw or None, headers=headers)
