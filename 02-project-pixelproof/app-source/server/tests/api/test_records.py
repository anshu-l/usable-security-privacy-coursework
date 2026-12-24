"""POST/GET/DELETE /v1/records: validation, idempotency and the 409 cases."""

from __future__ import annotations

import pytest

from tests.helpers import CRYPTO, register, signed


@pytest.fixture
def reg(client, db_path, device):
    register(client, db_path, device)
    return device


@pytest.fixture
def reg2(client, db_path, other_device, clock):
    clock.advance(1)
    register(client, db_path, other_device, email="asha.rao@iiitd.ac.in", name="Asha")
    return other_device


def post(client, dev, body):
    return signed(client, dev, "POST", "/v1/records", body)


def test_create_and_idempotent_retry(client, reg, clock):
    rec = reg.record()
    first = post(client, reg, rec)
    assert first.status_code == 201
    clock.advance(5)
    again = post(client, reg, rec)
    assert again.status_code == 200 and again.json() == first.json()
    # Still idempotent after the signed_at window has passed.
    clock.advance(3600)
    assert post(client, reg, rec).status_code == 200


def test_record_without_phash(client, reg):
    rec = reg.record(phash_alg=None, phash=None)
    assert post(client, reg, rec).status_code == 201
    body = client.get(f"/v1/records/{rec['photo_id']}").json()
    assert body["phash_alg"] is None and body["phash"] is None


def test_photo_exists(client, reg):
    rec = reg.record()
    post(client, reg, rec)
    changed = reg.record(photo_id=rec["photo_id"], width=1599)
    r = post(client, reg, changed)
    assert r.status_code == 409 and r.json()["code"] == "photo_exists"


def test_photo_exists_for_other_creator(client, reg, reg2):
    rec = reg.record()
    post(client, reg, rec)
    r = post(client, reg2, reg2.record(photo_id=rec["photo_id"]))
    assert r.json()["code"] == "photo_exists"


def test_hash_exists(client, reg, reg2):
    rec = reg.record()
    post(client, reg, rec)
    assert (
        post(client, reg, reg.record(image_sha256=rec["image_sha256"])).json()["code"]
        == "hash_exists"
    )
    assert (
        post(client, reg2, reg2.record(image_sha256=rec["image_sha256"])).json()["code"]
        == "hash_exists"
    )


def test_already_protected_near_duplicate(client, reg, reg2):
    rec = reg.record(phash="a5f0c3d1e2b49687")
    post(client, reg, rec)
    near = f"{int('a5f0c3d1e2b49687', 16) ^ 0x3FF:016x}"  # 10 bits away
    r = post(client, reg2, reg2.record(phash=near))
    assert r.status_code == 409 and r.json()["code"] == "already_protected"
    # The same creator may protect near-duplicates of their own photos.
    assert post(client, reg, reg.record(phash=near)).status_code == 201
    far = f"{int('a5f0c3d1e2b49687', 16) ^ 0xFFFFF000000:016x}"  # 20 bits away from both
    assert post(client, reg2, reg2.record(phash=far)).status_code == 201


def test_unpublished_record_does_not_block_near_duplicates(client, reg, reg2):
    rec = reg.record(phash="a5f0c3d1e2b49687")
    post(client, reg, rec)
    signed(client, reg, "DELETE", f"/v1/records/{rec['photo_id']}")
    assert post(client, reg2, reg2.record(phash="a5f0c3d1e2b49687")).status_code == 201


def test_bad_record_signature(client, reg):
    rec = reg.record()
    rec["width"] = 1601  # signature was over 1600
    r = post(client, reg, rec)
    assert r.status_code == 401 and r.json()["code"] == "invalid_signature"


def test_record_signed_for_other_key_id(client, reg):
    rec = reg.record(sign_key_id="KEY_8F2K9Q1ZP3TA")
    assert post(client, reg, rec).json()["code"] == "invalid_signature"


def test_vector_record_signature(client, reg, clock):
    """The REC vector carries KEY_8F2K9Q1ZP3TA; re-signing the same fields with the
    caller's key id is what the server verifies."""
    case = next(c for c in CRYPTO["cases"] if c["name"] == "rec")
    clock.now = 1792320127
    rec = reg.record(
        photo_id="9f3a1c20b7d84e55",
        image_sha256="e1f3be3580dfe268f232f4be6ef2e770537d0e973a2f83f8471f10b5f02e126c",
        phash="a5f0c3d1e2b49687",
        signed_at="2026-10-18T10:42:07Z",
    )
    # The vector signature is for another key id, so it must be rejected here...
    bad = dict(rec, signature=case["signature_b64"])
    assert post(client, reg, bad).json()["code"] == "invalid_signature"
    # ...and the correctly bound one accepted.
    assert post(client, reg, rec).status_code == 201


@pytest.mark.parametrize("delta", [-601, 601])
def test_signed_at_window(client, reg, clock, delta):
    from app.core.ids import iso

    rec = reg.record(signed_at=iso(clock() + delta))
    r = post(client, reg, rec)
    assert r.status_code == 422 and "signed_at" in r.json()["detail"]


@pytest.mark.parametrize(
    "over",
    [
        {"photo_id": "0000000000000000"},
        {"photo_id": "ffffffffffffffff"},
        {"photo_id": "9F3A1C20B7D84E55"},
        {"photo_id": "9f3a1c20b7d84e5"},
        {"image_sha256": "z" * 64},
        {"phash_alg": "phash"},
        {"phash_alg": None},
        {"phash": None},
        {"phash": "a5f0c3d1e2b4968"},
        {"width": 0},
        {"height": 20001},
        {"width": "1600"},
        {"width": 1600.0},
        {"wm_version": 0},
        {"wm_version": True},
        {"signed_at": "2026-10-18T10:42:07.000Z"},
        {"signed_at": "2026-02-30T10:42:07Z"},
        {"extra": 1},
    ],
)
def test_record_validation(client, reg, over):
    rec = reg.record()
    rec.update(over)
    r = post(client, reg, rec)
    assert r.status_code == 422, r.text
    assert r.json()["code"] == "validation_error"


def test_bad_signature_encoding(client, reg):
    rec = reg.record()
    rec["signature"] = "A" * 88
    assert post(client, reg, rec).status_code == 422


def test_lookup_unknown_unpublished_malformed_identical(client, reg):
    rec = reg.record()
    post(client, reg, rec)
    assert signed(client, reg, "DELETE", f"/v1/records/{rec['photo_id']}").status_code == 204
    bodies = []
    for pid in (rec["photo_id"], "1234567890abcdef", "0000000000000000", "nothex", "A" * 100):
        r = client.get(f"/v1/records/{pid}")
        assert r.status_code == 404
        b = r.json()
        b.pop("request_id")
        bodies.append((b, r.headers["content-type"]))
    assert all(x == bodies[0] for x in bodies)


def test_hidden_creator_has_no_name(client, db_path, other_device):
    register(client, db_path, other_device, email="hidden.creator@iiitd.ac.in", name=None)
    rec = other_device.record()
    post(client, other_device, rec)
    c = client.get(f"/v1/records/{rec['photo_id']}").json()["creator"]
    assert (
        c["display_mode"] == "hidden" and c["display_name"] is None and len(c["creator_code"]) == 6
    )


def test_cannot_touch_others_records(client, reg, reg2):
    rec = reg.record()
    post(client, reg, rec)
    r = signed(client, reg2, "DELETE", f"/v1/records/{rec['photo_id']}")
    assert r.status_code == 404 and r.json()["code"] == "not_found"
    assert client.get(f"/v1/records/{rec['photo_id']}").status_code == 200
    listing = signed(client, reg2, "GET", "/v1/records").json()
    assert listing["items"] == []
    r = signed(client, reg2, "DELETE", "/v1/records/nothex")
    assert r.status_code == 404


def test_unpublish_is_idempotent_for_owner(client, reg):
    rec = reg.record()
    post(client, reg, rec)
    assert signed(client, reg, "DELETE", f"/v1/records/{rec['photo_id']}").status_code == 204
    assert signed(client, reg, "DELETE", f"/v1/records/{rec['photo_id']}").status_code == 204
    items = signed(client, reg, "GET", "/v1/records").json()["items"]
    assert items[0]["status"] == "unpublished"
    me = signed(client, reg, "GET", "/v1/creators/me").json()
    assert me["record_count"] == 0


def test_list_limits_and_cursor_validation(client, reg):
    for q in ("limit=0", "limit=101", "limit=abc", "cursor=%21%21%21"):
        r = signed(client, reg, "GET", f"/v1/records?{q}")
        assert r.status_code == 422, q


def test_list_pagination_is_stable(client, reg, clock):
    ids = []
    for _ in range(5):
        rec = reg.record()
        post(client, reg, rec)
        ids.append(rec["photo_id"])
    clock.advance(1)
    seen, cursor = [], None
    while True:
        url = "/v1/records?limit=2" + (f"&cursor={cursor}" if cursor else "")
        page = signed(client, reg, "GET", url).json()
        seen += [i["photo_id"] for i in page["items"]]
        cursor = page["next_cursor"]
        if not cursor:
            break
    assert sorted(seen) == sorted(ids) and len(seen) == 5


def test_key_lookup(client, reg):
    r = client.get(f"/v1/keys/{reg.key_id}")
    assert r.status_code == 200
    assert set(r.json()) == {"key_id", "alg", "public_key", "status", "revoked_at", "creator"}
    for bad in ("KEY_000000000000", "nope", "KEY_" + "U" * 12):
        assert client.get(f"/v1/keys/{bad}").status_code == 404


def test_record_rate_limit_per_key(client, reg):
    for _ in range(60):
        assert post(client, reg, reg.record()).status_code == 201
    r = post(client, reg, reg.record())
    assert r.status_code == 429 and "Retry-After" in r.headers


def test_record_from_revoked_key_race(client, reg, db_path):
    """The insert trigger is the last line of defence if the key is revoked mid-request."""
    import sqlite3

    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA foreign_keys=ON")
    with pytest.raises(sqlite3.IntegrityError, match="key must be active"):
        conn.execute(
            "INSERT INTO records (photo_id, creator_id, key_id, image_sha256, width, height,"
            " wm_version, signed_at, received_at, signature) VALUES"
            " ('1234567890abcdef', (SELECT creator_id FROM creators LIMIT 1), 'KEY_000000000000',"
            " zeroblob(32), 1, 1, 1, 0, 0, zeroblob(64))"
        )
