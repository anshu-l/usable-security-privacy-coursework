"""Every device-signed request failure, in the PRD 12 check order."""

from __future__ import annotations

import sqlite3

import pytest

from tests.helpers import CRYPTO, Device, dumps, register, signed


@pytest.fixture
def reg(client, db_path, device):
    register(client, db_path, device)
    return device


def _code(r):
    return r.status_code, r.json()["code"]


def test_ok(client, reg):
    assert signed(client, reg, "GET", "/v1/creators/me").status_code == 200


@pytest.mark.parametrize("drop", ["X-PX-Key-Id", "X-PX-Timestamp", "X-PX-Nonce", "X-PX-Signature"])
def test_missing_header(client, reg, drop):
    h = reg.headers("GET", "/v1/creators/me")
    del h[drop]
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "invalid_signature")


@pytest.mark.parametrize(
    "name,value",
    [
        ("X-PX-Key-Id", "KEY_" + "I" * 12),
        ("X-PX-Key-Id", "x" * 5000),
        ("X-PX-Timestamp", "12a"),
        ("X-PX-Timestamp", "1" * 13),
        ("X-PX-Nonce", "short"),
        ("X-PX-Nonce", "A" * 21 + "="),
        ("X-PX-Signature", "A" * 87),
        ("X-PX-Signature", "!" * 88),
    ],
)
def test_malformed_header(client, reg, name, value):
    h = reg.headers("GET", "/v1/creators/me")
    h[name] = value
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "invalid_signature")


def test_unknown_key(client, reg):
    h = reg.headers("GET", "/v1/creators/me", key_id="KEY_000000000000")
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "unknown_key")


def test_unknown_key_checked_before_timestamp(client, reg, clock):
    h = reg.headers("GET", "/v1/creators/me", key_id="KEY_000000000000", ts=int(clock()) - 500)
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "unknown_key")


@pytest.mark.parametrize("shift", [-200, 200, 121, -121])
def test_stale_timestamp(client, reg, clock, shift):
    h = reg.headers("GET", "/v1/creators/me", ts=int(clock()) + shift)
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "stale_timestamp")


@pytest.mark.parametrize("shift", [-120, 120])
def test_timestamp_edge_accepted(client, reg, clock, shift):
    h = reg.headers("GET", "/v1/creators/me", ts=int(clock()) + shift)
    assert client.get("/v1/creators/me", headers=h).status_code == 200


def test_stale_checked_before_signature(client, reg, clock):
    h = reg.headers("GET", "/v1/creators/me", ts=int(clock()) + 500)
    h["X-PX-Signature"] = "A" * 86 + "=="
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "stale_timestamp")


def test_body_byte_changed(client, reg):
    body = {"display_mode": "named", "display_name": "Kabir Mehta"}
    raw = dumps(body)
    h = reg.headers("PATCH", "/v1/creators/me", raw)
    tampered = raw.replace(b"Kabir", b"Kabis")
    r = client.patch("/v1/creators/me", content=tampered, headers=h)
    assert _code(r) == (401, "invalid_signature")


def test_wrong_method_path_or_query(client, reg):
    h = reg.headers("GET", "/v1/records")
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "invalid_signature")
    h = reg.headers("GET", "/v1/records?limit=5")
    assert _code(client.get("/v1/records?limit=6", headers=h)) == (401, "invalid_signature")
    h = reg.headers("DELETE", "/v1/creators/me")
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "invalid_signature")


def test_query_order_does_not_matter(client, reg):
    h = reg.headers("GET", "/v1/records?limit=5&cursor=")
    r = client.get("/v1/records?cursor=&limit=5", headers=h)
    assert r.status_code == 200


def test_signed_by_other_key(client, reg):
    other = Device()
    h = other.headers("GET", "/v1/creators/me", key_id=reg.key_id, ts=int(reg.clock()))
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "invalid_signature")


def test_replayed_nonce(client, reg):
    h = reg.headers("GET", "/v1/creators/me")
    assert client.get("/v1/creators/me", headers=h).status_code == 200
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "replayed_nonce")


def test_bad_signature_does_not_store_nonce(client, reg, db_path):
    h = reg.headers("GET", "/v1/creators/me")
    good_sig = h["X-PX-Signature"]
    h["X-PX-Signature"] = "A" * 86 + "=="
    assert _code(client.get("/v1/creators/me", headers=h)) == (401, "invalid_signature")
    h["X-PX-Signature"] = good_sig
    assert client.get("/v1/creators/me", headers=h).status_code == 200


def test_revoked_key(client, reg, db_path, clock):
    conn = sqlite3.connect(db_path)
    conn.execute(
        "UPDATE keys SET status='revoked', revoked_at=?, revoke_reason='compromised'"
        " WHERE key_id=?",
        (int(clock()), reg.key_id),
    )
    conn.commit()
    assert _code(signed(client, reg, "GET", "/v1/creators/me")) == (403, "key_revoked")


def test_malformed_query_rejected(client, reg):
    h = reg.headers("GET", "/v1/records")
    r = client.get("/v1/records?a=%zz", headers=h)
    assert _code(r) == (401, "invalid_signature")


def test_vector_message_verifies_through_server_path(client, db_path, device, clock):
    """The PATCH vector signed with the seed is accepted when the clock matches."""
    register(client, db_path, device)
    case = next(c for c in CRYPTO["cases"] if c["name"] == "req_patch_me")
    lines = case["message"].split("\n")
    clock.now = int(lines[4])
    h = {
        "X-PX-Key-Id": device.key_id,
        "X-PX-Timestamp": lines[4],
        "X-PX-Nonce": lines[5],
        "X-PX-Signature": case["signature_b64"],
        "Content-Type": "application/json",
    }
    r = client.patch("/v1/creators/me", content=case["body"].encode(), headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["display_name"] == "Kabir Mehta"


def test_unsigned_request_to_signed_endpoint(client):
    assert _code(client.get("/v1/creators/me")) == (401, "invalid_signature")
    assert _code(client.post("/v1/keys/replace", json={})) == (401, "invalid_token")
