"""End-to-end happy paths through every endpoint."""

from __future__ import annotations

from tests.helpers import CRYPTO, Device, dumps, get_token, register, signed


def test_onboard_record_lookup(client, db_path, device):
    created = register(client, db_path, device)
    assert created["key_id"].startswith("KEY_") and len(created["key_id"]) == 16
    # CONTRACTS section 7 over the vector public key.
    assert created["creator_code"] == "47Z33Q"

    rec = device.record()
    r = signed(client, device, "POST", "/v1/records", rec)
    assert r.status_code == 201, r.text
    assert r.json()["photo_id"] == rec["photo_id"]

    r = client.get(f"/v1/records/{rec['photo_id']}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == {
        "photo_id",
        "image_sha256",
        "phash_alg",
        "phash",
        "width",
        "height",
        "wm_version",
        "signed_at",
        "signature",
        "received_at",
        "key",
        "creator",
    }
    assert body["key"] == {
        "key_id": device.key_id,
        "alg": "ed25519",
        "public_key": CRYPTO["public_key_b64"],
        "status": "active",
        "revoked_at": None,
    }
    assert body["creator"] == {
        "display_mode": "named",
        "display_name": "Kabir Mehta",
        "creator_code": "47Z33Q",
    }
    assert body["signature"] == rec["signature"]
    assert "creator_id" not in r.text and "email" not in r.text


def test_me_patch_list_key_time_health(client, db_path, device):
    register(client, db_path, device, name=None)
    r = signed(client, device, "GET", "/v1/creators/me")
    assert r.status_code == 200, r.text
    me = r.json()
    assert me["display_mode"] == "hidden" and me["display_name"] is None
    assert me["email_hint"] == "k***@iiitd.ac.in" and me["record_count"] == 0
    assert me["key"]["key_id"] == device.key_id and me["key"]["status"] == "active"

    r = signed(
        client,
        device,
        "PATCH",
        "/v1/creators/me",
        {"display_mode": "named", "display_name": "  Café Asha "},
    )
    assert r.status_code == 200, r.text
    assert r.json()["display_name"] == "Café Asha"

    for _ in range(3):
        assert signed(client, device, "POST", "/v1/records", device.record()).status_code == 201
    r = signed(client, device, "GET", "/v1/records?limit=2")
    page = r.json()
    assert r.status_code == 200 and len(page["items"]) == 2 and page["next_cursor"]
    r = signed(client, device, "GET", f"/v1/records?limit=2&cursor={page['next_cursor']}")
    assert len(r.json()["items"]) == 1 and r.json()["next_cursor"] is None

    r = client.get(f"/v1/keys/{device.key_id}")
    assert r.status_code == 200
    assert r.json()["creator"]["display_name"] == "Café Asha"

    r = client.get("/v1/time")
    assert r.json() == {"now": "2026-10-18T10:42:00Z", "unix": 1792320120}
    assert client.get("/v1/health").json() == {"status": "ok"}


def test_recovery_replaces_key_and_keeps_code(client, db_path, device, clock):
    created = register(client, db_path, device)
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    clock.advance(60)

    new = Device()
    new.clock = clock
    tok = get_token(client, db_path, " Kabir.Mehta@IIITD.ac.in")
    assert tok["purpose"] == "recovery"
    r = client.post(
        "/v1/keys/replace",
        json={
            "alg": "ed25519",
            "public_key": new.public_b64,
            "pop_signature": new.pop(tok["onboarding_token"]),
        },
        headers={"Authorization": f"Bearer {tok['onboarding_token']}"},
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["creator_code"] == created["creator_code"]
    assert body["revoked_key_ids"] == [device.key_id]
    new.key_id = body["key_id"]

    # Old key can no longer act; old records stay published with the revoked key info.
    assert (
        signed(client, device, "POST", "/v1/records", device.record()).json()["code"]
        == "key_revoked"
    )
    pub = client.get(f"/v1/records/{rec['photo_id']}").json()
    assert pub["key"]["status"] == "revoked" and pub["key"]["revoked_at"] == "2026-10-18T10:43:00Z"

    r = signed(client, new, "GET", "/v1/records")
    assert [i["photo_id"] for i in r.json()["items"]] == [rec["photo_id"]]


def test_voluntary_replace_signed_by_current_key(client, db_path, device):
    register(client, db_path, device)
    new = Device()
    headers_nonce = "AAECAwQFBgcICQoLDA0ODw"
    body = {"alg": "ed25519", "public_key": new.public_b64, "pop_signature": new.pop(headers_nonce)}
    raw = dumps(body)
    r = client.post(
        "/v1/keys/replace",
        content=raw,
        headers=device.headers("POST", "/v1/keys/replace", raw, nonce=headers_nonce),
    )
    assert r.status_code == 201, r.text
    assert r.json()["revoked_key_ids"] == [device.key_id]


def test_delete_account(client, db_path, device, clock):
    register(client, db_path, device)
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    r = signed(client, device, "DELETE", "/v1/creators/me")
    assert r.status_code == 204
    assert client.get(f"/v1/records/{rec['photo_id']}").status_code == 404
    key = client.get(f"/v1/keys/{device.key_id}").json()
    assert key["status"] == "revoked" and key["creator"]["display_name"] is None
    assert signed(client, device, "GET", "/v1/creators/me").json()["code"] == "key_revoked"
    # The address is free again and registers as a new creator.
    clock.advance(31)
    assert get_token(client, db_path, "kabir.mehta@iiitd.ac.in")["purpose"] == "register"
