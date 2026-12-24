"""End-to-end smoke test: onboarding -> create record -> public lookup.

Uses only the standard library plus `cryptography` (already installed with the
server), so it also runs on the VM. By default it signs with the RFC 8032 test
seed from spec/vectors/crypto.json; that public key can be registered once per
database, so pass --random-key when re-running against the same database.

    python scripts/smoke.py --base-url http://127.0.0.1:8000
    python scripts/smoke.py --base-url https://10.0.0.5 --cafile caddy-root.crt \\
        --mail-url http://127.0.0.1:8000/dev/mail --random-key
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import secrets
import ssl
import sys
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

VECTOR_SEED = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"


class Api:
    def __init__(self, base: str, cafile: str | None) -> None:
        self.base = base.rstrip("/")
        self.ctx = ssl.create_default_context(cafile=cafile) if cafile else None
        self.offset = 0

    def call(self, method: str, path: str, body: bytes | None = None, headers=None):
        req = urllib.request.Request(self.base + path, data=body, method=method)  # noqa: S310
        for k, v in (headers or {}).items():
            req.add_header(k, v)
        if body is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, context=self.ctx, timeout=10) as r:  # noqa: S310  # nosec B310
                raw = r.read()
                return r.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--mail-url", default=None, help="defaults to <base-url>/dev/mail")
    ap.add_argument("--cafile", default=None)
    ap.add_argument("--email", default="smoke.test@iiitd.ac.in")
    ap.add_argument("--random-key", action="store_true")
    args = ap.parse_args()

    api = Api(args.base_url, args.cafile)
    seed = secrets.token_bytes(32) if args.random_key else bytes.fromhex(VECTOR_SEED)
    sk = Ed25519PrivateKey.from_private_bytes(seed)
    pk_b64 = b64(sk.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw))

    def step(name: str, status: int, want: int, body) -> None:
        ok = status == want
        print(f"{'ok ' if ok else 'FAIL'} {name}: {status}")
        if not ok:
            print(json.dumps(body, indent=2))
            sys.exit(1)

    status, body = api.call("GET", "/v1/health")
    step("health", status, 200, body)
    status, t = api.call("GET", "/v1/time")
    step("time", status, 200, t)
    api.offset = t["unix"] - int(time.time())

    status, body = api.call("POST", "/v1/otp/request", json.dumps({"email": args.email}).encode())
    step("otp request", status, 202, body)
    otp_id = body["otp_id"]

    # Mail leaves through a background outbox, so the code can take a moment.
    mail = Api(args.mail_url.rsplit("/dev/mail", 1)[0], None) if args.mail_url else api
    for _ in range(20):
        status, inbox = mail.call("GET", "/dev/mail?limit=1")
        msgs = inbox.get("messages", []) if status == 200 else []
        if msgs and msgs[0]["email"] == args.email.lower():
            break
        time.sleep(0.25)
    step("read mock mail", status, 200, inbox)
    code = inbox["messages"][0]["code"]

    status, body = api.call(
        "POST", "/v1/otp/verify", json.dumps({"otp_id": otp_id, "code": code}).encode()
    )
    step("otp verify", status, 200, body)
    token, purpose = body["onboarding_token"], body["purpose"]
    pop = b64(sk.sign(f"PXP1-REG\n{hashlib.sha256(token.encode()).hexdigest()}\n{pk_b64}".encode()))
    auth = {"Authorization": f"Bearer {token}"}
    if purpose == "register":
        payload = {
            "alg": "ed25519",
            "public_key": pk_b64,
            "pop_signature": pop,
            "display_mode": "named",
            "display_name": "Smoke Test",
        }
        status, body = api.call("POST", "/v1/creators", json.dumps(payload).encode(), auth)
        step("register creator", status, 201, body)
    else:
        payload = {"alg": "ed25519", "public_key": pk_b64, "pop_signature": pop}
        status, body = api.call("POST", "/v1/keys/replace", json.dumps(payload).encode(), auth)
        step("recover (replace key)", status, 201, body)
    key_id, creator_code = body["key_id"], body["creator_code"]
    print(f"     key_id={key_id} creator_code={creator_code}")

    now = int(time.time()) + api.offset
    photo_id = secrets.token_hex(8)
    rec = {
        "photo_id": photo_id,
        "image_sha256": hashlib.sha256(secrets.token_bytes(32)).hexdigest(),
        "phash_alg": "dhash64",
        "phash": secrets.token_hex(8),
        "width": 1600,
        "height": 1200,
        "wm_version": 1,
        "signed_at": datetime.fromtimestamp(now, tz=UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    rec_msg = "\n".join(
        [
            "PXP1-REC",
            rec["photo_id"],
            rec["image_sha256"],
            f"{rec['phash_alg']}:{rec['phash']}",
            f"{rec['width']}x{rec['height']}",
            str(rec["wm_version"]),
            rec["signed_at"],
            key_id,
        ]
    )
    rec["signature"] = b64(sk.sign(rec_msg.encode()))
    raw = json.dumps(rec, separators=(",", ":")).encode()
    nonce = base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("=")
    req_msg = "\n".join(
        ["PXP1-REQ", "POST", "/v1/records", "", str(now), nonce, hashlib.sha256(raw).hexdigest()]
    )
    headers = {
        "X-PX-Key-Id": key_id,
        "X-PX-Timestamp": str(now),
        "X-PX-Nonce": nonce,
        "X-PX-Signature": b64(sk.sign(req_msg.encode())),
    }
    status, body = api.call("POST", "/v1/records", raw, headers)
    step("create record", status, 201, body)

    status, body = api.call("GET", f"/v1/records/{photo_id}")
    step("public lookup", status, 200, body)
    same = (
        body["key"]["public_key"] == pk_b64
        and body["creator"]["creator_code"] == creator_code
        and body["signature"] == rec["signature"]
    )
    step("lookup returns the signed record", 200 if same else 0, 200, body)
    status, body = api.call("GET", "/v1/records/1234567890abcdef")
    step("unknown lookup is 404", status, 404, body)
    print("smoke test passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
