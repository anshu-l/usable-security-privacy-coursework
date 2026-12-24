"""The PRD section 13 abuse list, one test per item."""

from __future__ import annotations

import json
import logging
import secrets
import sqlite3

import pytest

from app.config import ConfigError
from app.core.logging import JsonFormatter
from app.main import create_app
from tests.conftest import make_settings
from tests.helpers import Device, dumps, last_code, register, request_otp, signed


def test_six_wrong_codes_lock_number_and_correct_code_refused(client, db_path, clock):
    otp_id = request_otp(client, "kabir.mehta@iiitd.ac.in").json()["otp_id"]
    code = last_code(db_path)
    wrong = "000000" if code != "000000" else "111111"
    results = [
        client.post("/v1/otp/verify", json={"otp_id": otp_id, "code": wrong}).json()["code"]
        for _ in range(6)
    ]
    assert results == ["otp_invalid"] * 4 + ["otp_locked"] * 2
    for _ in range(3):
        clock.advance(299)
        r = client.post("/v1/otp/verify", json={"otp_id": otp_id, "code": code})
        assert r.json()["code"] == "otp_locked"


def test_replayed_signed_request(client, db_path, device):
    register(client, db_path, device)
    h = device.headers("GET", "/v1/creators/me")
    assert client.get("/v1/creators/me", headers=h).status_code == 200
    assert client.get("/v1/creators/me", headers=h).json()["code"] == "replayed_nonce"


def test_one_changed_body_byte(client, db_path, device):
    register(client, db_path, device)
    rec = device.record()
    raw = dumps(rec)
    h = device.headers("POST", "/v1/records", raw)
    flipped = bytearray(raw)
    flipped[-3] ^= 0x01
    r = client.post("/v1/records", content=bytes(flipped), headers=h)
    assert r.json()["code"] == "invalid_signature"


def test_timestamp_shifted_200s(client, db_path, device, clock):
    register(client, db_path, device)
    for shift in (200, -200):
        h = device.headers("GET", "/v1/creators/me", ts=int(clock()) + shift)
        assert client.get("/v1/creators/me", headers=h).json()["code"] == "stale_timestamp"


def test_missing_or_foreign_pop(client, db_path):
    from tests.helpers import get_token

    t = get_token(client, db_path, "kabir.mehta@iiitd.ac.in")["onboarding_token"]
    d, foreign = Device(), Device()
    base = {
        "alg": "ed25519",
        "public_key": d.public_b64,
        "display_mode": "hidden",
        "display_name": None,
    }
    auth = {"Authorization": f"Bearer {t}"}
    assert client.post("/v1/creators", json=base, headers=auth).status_code == 422
    r = client.post("/v1/creators", json={**base, "pop_signature": foreign.pop(t)}, headers=auth)
    assert r.json()["code"] == "invalid_signature"


def test_token_for_wrong_purpose(client, db_path, device, clock):
    from tests.helpers import get_token

    register(client, db_path, device)
    clock.advance(31)
    t = get_token(client, db_path, "kabir.mehta@iiitd.ac.in")["onboarding_token"]  # recovery
    d = Device()
    r = client.post(
        "/v1/creators",
        json={
            "alg": "ed25519",
            "public_key": d.public_b64,
            "pop_signature": d.pop(t),
            "display_mode": "hidden",
            "display_name": None,
        },
        headers={"Authorization": f"Bearer {t}"},
    )
    assert r.json()["code"] == "invalid_token"


def test_someone_elses_record_is_not_found(client, db_path, device, other_device, clock):
    register(client, db_path, device)
    clock.advance(1)
    register(client, db_path, other_device, email="asha.rao@iiitd.ac.in")
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    unknown = signed(client, other_device, "DELETE", "/v1/records/1234567890abcdef").json()
    foreign = signed(client, other_device, "DELETE", f"/v1/records/{rec['photo_id']}").json()
    for b in (unknown, foreign):
        b.pop("request_id")
    assert unknown == foreign and foreign["code"] == "not_found"
    assert signed(client, other_device, "GET", "/v1/records").json()["items"] == []


def test_duplicate_photo_id_or_hash_is_409(client, db_path, device):
    register(client, db_path, device)
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    dup_id = device.record(photo_id=rec["photo_id"])
    dup_hash = device.record(image_sha256=rec["image_sha256"])
    assert signed(client, device, "POST", "/v1/records", dup_id).status_code == 409
    assert signed(client, device, "POST", "/v1/records", dup_hash).status_code == 409


def test_100_random_lookups_hit_429_and_404s_identical(client):
    statuses, bodies = [], []
    for _ in range(100):
        r = client.get(f"/v1/records/{secrets.token_hex(8)}")
        statuses.append(r.status_code)
        if r.status_code == 404:
            b = r.json()
            b.pop("request_id")
            bodies.append(json.dumps(b, sort_keys=True))
    assert 429 in statuses
    assert len(set(bodies)) == 1


@pytest.mark.parametrize(
    "content,ctype,status",
    [
        (b'{"email":"' + b"1" * 17000 + b'"}', "application/json", 413),
        (b'{"email":"kabir@iiitd.ac.in"}', "text/plain", 415),
        (b'{"email":"kabir@iiitd.ac.in","role":"admin"}', "application/json", 422),
    ],
)
def test_oversized_wrongtype_unknownfield(client, content, ctype, status):
    r = client.post("/v1/otp/request", content=content, headers={"Content-Type": ctype})
    assert r.status_code == status


def test_sql_and_script_metacharacters_stored_harmlessly(client, db_path, device):
    nasty = "'); DROP TABLE records;--<script>"
    register(client, db_path, device, name=nasty)
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    body = client.get(f"/v1/records/{rec['photo_id']}").json()
    assert body["creator"]["display_name"] == nasty
    conn = sqlite3.connect(db_path)
    assert conn.execute("SELECT count(*) FROM records").fetchone()[0] == 1
    r = client.get("/v1/records/' OR 1=1 --")
    assert r.status_code == 404


def test_mock_mail_with_production_refuses_to_start(db_path):
    with pytest.raises(ConfigError):
        create_app(make_settings(db_path, env="production", mock_mail=True))


def test_no_photo_id_or_email_in_any_log_line(client, db_path, device, caplog):
    caplog.set_level(logging.DEBUG)
    register(client, db_path, device)
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    pid = rec["photo_id"]
    # A check (lookup) of a known, an unknown and a malformed ID; plus a delete.
    client.get(f"/v1/records/{pid}")
    client.get("/v1/records/1234567890abcdef")
    client.get("/v1/records/zz" + pid)
    signed(client, device, "DELETE", f"/v1/records/{pid}")
    logging.getLogger("pxp.test").info("looked up %s", pid)  # even a careless call is redacted
    logging.getLogger("pxp.test").info("mail for %s", "kabir.mehta@iiitd.ac.in")
    fmt = JsonFormatter()
    assert caplog.records, "expected some log lines"
    for rec_ in caplog.records:
        for text in (rec_.getMessage(), fmt.format(rec_)):
            for secret in (pid, "1234567890abcdef", "kabir.mehta", device.public_b64):
                assert secret not in text, text
    assert any(getattr(r, "route", None) == "/v1/records/{photo_id}" for r in caplog.records)
