"""Rate limits from the PRD 13 table, driven by the fake clock."""

from __future__ import annotations

import sqlite3

from tests.helpers import register, signed


def xff(i):
    return {"X-Forwarded-For": f"10.9.{i // 250}.{i % 250}"}


def test_otp_request_ip_limit(client, clock):
    codes = [
        client.post("/v1/otp/request", json={"email": f"user{i:02d}@iiitd.ac.in"}).status_code
        for i in range(11)
    ]
    assert codes == [202] * 10 + [429]
    clock.advance(3601)
    assert client.post("/v1/otp/request", json={"email": "user99@iiitd.ac.in"}).status_code == 202


def test_otp_request_ip_limit_demo_profile(make_client):
    c = make_client(rate_limit_profile="demo")
    codes = [
        c.post("/v1/otp/request", json={"email": f"user{i:04d}@iiitd.ac.in"}).status_code
        for i in range(51)
    ]
    assert codes[:50] == [202] * 50 and codes[50] == 429


def test_otp_request_global_limit_alerts(make_client, db_path):
    c = make_client(rate_limit_profile="demo")
    statuses = []
    for i in range(205):
        r = c.post("/v1/otp/request", json={"email": f"user{i:08d}@iiitd.ac.in"}, headers=xff(i))
        statuses.append(r.status_code)
    assert statuses[:200] == [202] * 200 and set(statuses[200:]) == {429}
    conn = sqlite3.connect(db_path)
    n = conn.execute("SELECT count(*) FROM audit_log WHERE event='rate_limit_global'").fetchone()[0]
    assert n == 1


def test_otp_request_global_daily_cap(make_client, clock):
    """400 a day in total keeps the sending mailbox under its provider quota."""
    c = make_client(rate_limit_profile="demo")
    sent = 0
    for hour in range(3):
        for i in range(200):
            n = hour * 200 + i
            r = c.post(
                "/v1/otp/request", json={"email": f"day{n:05d}@iiitd.ac.in"}, headers=xff(n)
            )
            sent += r.status_code == 202
        clock.advance(3601)
    assert sent == 400


def test_otp_verify_ip_limit(client, clock):
    codes = [
        client.post("/v1/otp/verify", json={"otp_id": "A" * 22, "code": "123456"}).status_code
        for _ in range(21)
    ]
    assert codes == [400] * 20 + [429]
    clock.advance(601)
    assert (
        client.post("/v1/otp/verify", json={"otp_id": "A" * 22, "code": "123456"}).status_code
        == 400
    )


def test_onboarding_ip_limit(client):
    codes = [client.post("/v1/keys/replace", json={}).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]
    # One budget covers both onboarding endpoints.
    assert client.post("/v1/creators", json={}).status_code == 429


def test_key_lookup_ip_limit(client, clock):
    codes = [client.get("/v1/keys/KEY_000000000000").status_code for _ in range(61)]
    assert codes == [404] * 60 + [429]


def test_record_lookup_burst_and_minute(client, db_path, device, clock):
    register(client, db_path, device)
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    url = f"/v1/records/{rec['photo_id']}"
    codes = [client.get(url).status_code for _ in range(21)]
    assert codes == [200] * 20 + [429]
    statuses = []
    for _ in range(4):
        clock.advance(11)
        statuses += [client.get(url).status_code for _ in range(20)]
    # 20 + 40 = 60 per minute allowed, then the minute limit bites.
    assert statuses.count(200) == 40 and statuses[-1] == 429


def test_miss_block(client, clock):
    for i in range(20):
        clock.advance(1)
        assert client.get(f"/v1/records/{i:016x}1").status_code == 404
    r = client.get("/v1/records/1234567890abcdef")
    assert r.status_code == 429 and int(r.headers["Retry-After"]) == 300
    clock.advance(299)
    assert client.get("/v1/records/1234567890abcdef").status_code == 429
    clock.advance(2)
    assert client.get("/v1/records/1234567890abcdef").status_code == 404
    # Another IP is unaffected.
    assert client.get("/v1/records/1234567890abcdef", headers=xff(1)).status_code == 404


def test_signed_key_limit(client, db_path, device, clock):
    register(client, db_path, device)
    codes = [signed(client, device, "GET", "/v1/creators/me").status_code for _ in range(121)]
    assert codes == [200] * 120 + [429]


def test_everything_limit(client, clock):
    codes = [client.get("/v1/time").status_code for _ in range(301)]
    assert codes == [200] * 300 + [429]
    clock.advance(61)
    assert client.get("/v1/time").status_code == 200


def test_records_post_daily_limit(client, db_path, device, clock):
    register(client, db_path, device)
    created = 0
    for _ in range(9):
        for _ in range(60):
            r = signed(client, device, "POST", "/v1/records", device.record())
            if r.status_code == 201:
                created += 1
        clock.advance(61)
    assert created == 500
    r = signed(client, device, "POST", "/v1/records", device.record())
    assert r.status_code == 429 and int(r.headers["Retry-After"]) > 3600
