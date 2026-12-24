"""OTP by email: lifecycle, address rules, delivery and onboarding tokens."""

from __future__ import annotations

import hashlib
import sqlite3

import pytest

from app.core.otp import MailOutbox, MockMailSender
from tests.helpers import Device, get_token, last_code, register, request_otp

EMAIL = "kabir.mehta@iiitd.ac.in"


def _verify(client, otp_id, code):
    return client.post("/v1/otp/verify", json={"otp_id": otp_id, "code": code})


def test_request_response_shape_and_storage(client, db_path):
    r = request_otp(client, EMAIL)
    assert r.status_code == 202
    body = r.json()
    assert set(body) == {"otp_id", "resend_after_s", "expires_in_s"}
    assert body["resend_after_s"] == 30 and body["expires_in_s"] == 600
    code = last_code(db_path)
    conn = sqlite3.connect(db_path)
    row = conn.execute(
        "SELECT email_hash, code_mac, purpose, email_hint FROM otp_challenges"
    ).fetchone()
    # Neither the address nor the code is stored in the challenge; only a hint.
    assert EMAIL.encode() not in row[0] and code.encode() not in row[1]
    assert row[2] == "register" and row[3] == "k***@iiitd.ac.in"


def test_identical_response_for_new_and_known_addresses(client, db_path, device, clock):
    register(client, db_path, device, email=EMAIL)
    clock.advance(31)
    known = request_otp(client, EMAIL)
    new = request_otp(client, "new.person@iiitd.ac.in")
    assert known.status_code == new.status_code == 202
    assert set(known.json()) == set(new.json())
    assert {k: v for k, v in known.json().items() if k != "otp_id"} == {
        k: v for k, v in new.json().items() if k != "otp_id"
    }
    assert known.headers["content-type"] == new.headers["content-type"]


@pytest.mark.parametrize(
    "email",
    [
        "kabir",
        "kabir@gmail.com",  # domain not allowed: no mail relay to arbitrary addresses
        "kabir@students.iiitd.ac.in",  # subdomains are other domains
        "kabir@iiitd.ac.in.evil.com",
        "kabir@iiitd.ac.in.",
        "kabir+demo@iiitd.ac.in",  # one mailbox, many accounts
        "kabir@@iiitd.ac.in",
        "a@b@iiitd.ac.in",
        '"kabir"@iiitd.ac.in',
        "kabir mehta@iiitd.ac.in",
        "kabir..mehta@iiitd.ac.in",
        ".kabir@iiitd.ac.in",
        "kabir.@iiitd.ac.in",
        "kabir@iiitd.ac.in\r\nBcc: victim@gmail.com",  # header injection
        "kabir@iiitd.ac.in\nX: y",
        "\u0430dmin@iiitd.ac.in",  # Cyrillic a
        "\u212aabir@iiitd.ac.in",  # Kelvin sign, lower() would turn it into k
        "kabir@\uff49iitd.ac.in",  # full-width i
        "k" * 65 + "@iiitd.ac.in",
    ],
)
def test_invalid_or_foreign_email_is_422(client, email):
    r = request_otp(client, email)
    assert r.status_code == 422 and r.json()["code"] == "validation_error"
    assert "@iiitd.ac.in" in r.json()["detail"]
    # The submitted value is never echoed (it would also reach logs and caches).
    local = email.split("@")[0]
    assert email not in r.text and (len(local) < 4 or local not in r.text)


def test_case_and_spacing_variants_are_one_address(client, db_path):
    assert request_otp(client, "  Kabir.Mehta@IIITD.AC.IN ").status_code == 202
    r = request_otp(client, EMAIL)
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"
    conn = sqlite3.connect(db_path)
    assert conn.execute("SELECT email FROM mock_mail").fetchone()[0] == EMAIL


def test_code_is_single_use(client, db_path):
    otp_id = request_otp(client, EMAIL).json()["otp_id"]
    code = last_code(db_path)
    assert _verify(client, otp_id, code).status_code == 200
    r = _verify(client, otp_id, code)
    assert r.status_code == 400 and r.json()["code"] == "otp_invalid"


def test_expired_code_is_otp_invalid(client, db_path, clock):
    otp_id = request_otp(client, EMAIL).json()["otp_id"]
    code = last_code(db_path)
    clock.advance(601)
    r = _verify(client, otp_id, code)
    assert r.json()["code"] == "otp_invalid"


def test_wrong_and_unknown_challenge_share_one_error(client, db_path):
    otp_id = request_otp(client, EMAIL).json()["otp_id"]
    code = last_code(db_path)
    wrong = "000000" if code != "000000" else "111111"
    a = _verify(client, otp_id, wrong).json()
    b = _verify(client, "A" * 22, wrong).json()
    a.pop("request_id"), b.pop("request_id")
    assert a == b and a["code"] == "otp_invalid"


def test_new_code_supersedes_old(client, db_path, clock):
    first = request_otp(client, EMAIL).json()["otp_id"]
    first_code = last_code(db_path)
    clock.advance(31)
    second = request_otp(client, EMAIL).json()["otp_id"]
    assert _verify(client, first, first_code).json()["code"] == "otp_invalid"
    assert _verify(client, second, last_code(db_path)).status_code == 200


def test_resend_gap_and_hourly_cap(client, clock):
    assert request_otp(client, EMAIL).status_code == 202
    r = request_otp(client, EMAIL)
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"
    assert int(r.headers["Retry-After"]) == 30
    clock.advance(30)
    assert request_otp(client, EMAIL).status_code == 202
    clock.advance(30)
    assert request_otp(client, EMAIL).status_code == 202
    clock.advance(30)
    r = request_otp(client, EMAIL)
    assert r.status_code == 429
    assert int(r.headers["Retry-After"]) == 3600 - 90
    clock.advance(3600 - 90)
    assert request_otp(client, EMAIL).status_code == 202


def test_address_limits_survive_restart(make_client, clock):
    a = make_client()
    assert request_otp(a, EMAIL).status_code == 202
    b = make_client()  # a fresh process: in-memory limits are empty
    assert request_otp(b, EMAIL).status_code == 429


def test_address_limits_not_relaxed_by_demo_profile(make_client, clock):
    c = make_client(rate_limit_profile="demo")
    for _ in range(3):
        assert request_otp(c, EMAIL).status_code == 202
        clock.advance(31)
    assert request_otp(c, EMAIL).status_code == 429


def test_five_failures_lock_address(client, db_path, clock):
    otp_id = request_otp(client, EMAIL).json()["otp_id"]
    code = last_code(db_path)
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(4):
        assert _verify(client, otp_id, wrong).json()["code"] == "otp_invalid"
    r = _verify(client, otp_id, wrong)
    assert r.status_code == 429 and r.json()["code"] == "otp_locked"
    assert int(r.headers["Retry-After"]) == 900
    # Correct code refused during the lock, and no new code can be requested.
    assert _verify(client, otp_id, code).json()["code"] == "otp_locked"
    assert request_otp(client, EMAIL).json()["code"] == "otp_locked"
    conn = sqlite3.connect(db_path)
    assert (
        conn.execute("SELECT count(*) FROM audit_log WHERE event='otp_locked'").fetchone()[0] == 1
    )
    clock.advance(901)
    assert get_token(client, db_path, EMAIL)["purpose"] == "register"


def test_failures_reset_after_success(client, db_path, clock):
    otp_id = request_otp(client, EMAIL).json()["otp_id"]
    code = last_code(db_path)
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(4):
        _verify(client, otp_id, wrong)
    assert _verify(client, otp_id, code).status_code == 200
    clock.advance(31)
    otp_id = request_otp(client, EMAIL).json()["otp_id"]
    code = last_code(db_path)
    wrong = "000000" if code != "000000" else "111111"
    assert _verify(client, otp_id, wrong).json()["code"] == "otp_invalid"


def test_token_format_and_storage(client, db_path):
    tok = get_token(client, db_path, EMAIL)
    t = tok["onboarding_token"]
    assert len(t) == 64 and all(c in "0123456789abcdef" for c in t)
    assert tok["expires_in_s"] == 900
    conn = sqlite3.connect(db_path)
    stored = conn.execute("SELECT token_hash FROM onboarding_tokens").fetchone()[0]
    assert stored == hashlib.sha256(t.encode()).digest()


def _create(client, token, device, **over):
    body = {
        "alg": "ed25519",
        "public_key": device.public_b64,
        "pop_signature": device.pop(token),
        "display_mode": "hidden",
        "display_name": None,
        **over,
    }
    return client.post("/v1/creators", json=body, headers={"Authorization": f"Bearer {token}"})


def test_token_single_use(client, db_path):
    t = get_token(client, db_path, EMAIL)["onboarding_token"]
    assert _create(client, t, Device()).status_code == 201
    r = _create(client, t, Device())
    assert r.status_code == 401 and r.json()["code"] == "invalid_token"


def test_token_expires(client, db_path, clock):
    t = get_token(client, db_path, EMAIL)["onboarding_token"]
    clock.advance(901)
    assert _create(client, t, Device()).json()["code"] == "invalid_token"


def test_missing_or_malformed_token(client):
    d = Device()
    body = {
        "alg": "ed25519",
        "public_key": d.public_b64,
        "pop_signature": d.pop("x"),
        "display_mode": "hidden",
        "display_name": None,
    }
    for headers in (
        {},
        {"Authorization": "Basic abc"},
        {"Authorization": "Bearer " + "g" * 64},
        {"Authorization": "Bearer " + "a" * 64},
    ):
        r = client.post("/v1/creators", json=body, headers=headers)
        assert r.status_code == 401 and r.json()["code"] == "invalid_token"


def test_recovery_token_rejected_for_register_and_vice_versa(client, db_path, device, clock):
    register(client, db_path, device, email=EMAIL)
    clock.advance(31)
    rec = get_token(client, db_path, EMAIL)
    assert rec["purpose"] == "recovery"
    assert _create(client, rec["onboarding_token"], Device()).json()["code"] == "invalid_token"

    reg = get_token(client, db_path, "other.person@iiitd.ac.in")
    new = Device()
    r = client.post(
        "/v1/keys/replace",
        json={
            "alg": "ed25519",
            "public_key": new.public_b64,
            "pop_signature": new.pop(reg["onboarding_token"]),
        },
        headers={"Authorization": f"Bearer {reg['onboarding_token']}"},
    )
    assert r.status_code == 401 and r.json()["code"] == "invalid_token"


def test_pop_is_mandatory(client, db_path):
    t = get_token(client, db_path, EMAIL)["onboarding_token"]
    d, other = Device(), Device()
    # Missing PoP field.
    r = client.post(
        "/v1/creators",
        json={
            "alg": "ed25519",
            "public_key": d.public_b64,
            "display_mode": "hidden",
            "display_name": None,
        },
        headers={"Authorization": f"Bearer {t}"},
    )
    assert r.status_code == 422
    # PoP signed by another key.
    assert _create(client, t, d, pop_signature=other.pop(t)).json()["code"] == "invalid_signature"
    # PoP over a different token.
    assert (
        _create(client, t, d, pop_signature=d.pop("f" * 64)).json()["code"] == "invalid_signature"
    )
    # A failed attempt does not burn the token.
    assert _create(client, t, d).status_code == 201


def test_duplicate_public_key_rejected(client, db_path, clock):
    d = Device()
    t1 = get_token(client, db_path, EMAIL)["onboarding_token"]
    assert _create(client, t1, d).status_code == 201
    t2 = get_token(client, db_path, "other.person@iiitd.ac.in")["onboarding_token"]
    r = _create(client, t2, d)
    assert r.status_code == 422


def test_invalid_public_key_point(client, db_path):
    t = get_token(client, db_path, EMAIL)["onboarding_token"]
    d = Device()
    r = _create(client, t, d, public_key="A" * 43 + "=")
    assert r.status_code in (401, 422)


def test_display_name_rules(make_client, db_path):
    client = make_client(rate_limit_profile="demo")  # more than 5 attempts from one IP
    t = get_token(client, db_path, EMAIL)["onboarding_token"]
    d = Device()
    for mode, name in (
        ("named", None),
        ("hidden", "Asha"),
        ("named", ""),
        ("named", "a" * 41),
        ("named", "bad\u0000name"),
        ("named", "rtl‮override"),
        ("named", "   "),
    ):
        r = _create(client, t, d, display_mode=mode, display_name=name)
        assert r.status_code == 422, (mode, name)
    assert _create(client, t, d, display_mode="named", display_name="a" * 40).status_code == 201


def test_address_registered_meanwhile_invalidates_token(client, db_path, clock):
    t1 = get_token(client, db_path, EMAIL)["onboarding_token"]
    clock.advance(31)
    t2 = get_token(client, db_path, EMAIL)["onboarding_token"]
    assert _create(client, t1, Device()).status_code == 201
    assert _create(client, t2, Device()).json()["code"] == "invalid_token"


def test_mail_has_the_code_and_no_links(client, db_path, device, clock):
    request_otp(client, EMAIL)
    conn = sqlite3.connect(db_path)
    email, code, body = conn.execute("SELECT email, code, body FROM mock_mail").fetchone()
    assert email == EMAIL and code in body and "10 minutes" in body
    assert "http" not in body.lower() and "never asks for this code" in body
    assert "recover" not in body
    register(client, db_path, device, email="someone.else@iiitd.ac.in")
    clock.advance(31)
    request_otp(client, "someone.else@iiitd.ac.in")
    body = conn.execute("SELECT body FROM mock_mail ORDER BY id DESC").fetchone()[0]
    assert "recover your PixelProof account" in body


class _RefusingOutbox(MailOutbox):
    def __init__(self) -> None:
        super().__init__(MockMailSender(":memory:"), "PixelProof <x@example.org>", threaded=False)

    def submit(self, to: str, code: str, purpose: str, now: int) -> bool:
        return False


def test_outbox_filling_up_mid_request_answers_503_and_leaves_no_code(make_client, db_path):
    c = make_client(mail_outbox=_RefusingOutbox())
    r = request_otp(c, EMAIL)
    assert r.status_code == 503 and r.json()["code"] == "mail_unavailable"
    assert int(r.headers["Retry-After"]) == 30
    conn = sqlite3.connect(db_path)
    # Never sent: nothing may verify, and it must not count against any limit.
    assert conn.execute("SELECT count(*) FROM otp_challenges").fetchone()[0] == 0


class _FullOutbox(MailOutbox):
    def __init__(self, db_path: str) -> None:
        super().__init__(MockMailSender(db_path), "PixelProof <x@example.org>", threaded=False)
        self.full = False

    def has_room(self) -> bool:
        return not self.full


def test_full_outbox_keeps_the_previous_code_valid(make_client, db_path, clock):
    box = _FullOutbox(db_path)
    c = make_client(mail_outbox=box)
    otp_id = request_otp(c, EMAIL).json()["otp_id"]
    code = last_code(db_path)
    clock.advance(31)
    box.full = True
    r = request_otp(c, EMAIL)
    assert r.status_code == 503 and r.json()["code"] == "mail_unavailable"
    assert _verify(c, otp_id, code).status_code == 200


def test_old_challenge_cannot_be_used_to_lock_an_address(client, db_path, clock):
    """Wrong codes against an expired or used challenge used to count towards the
    5-failure lock, so one old otp_id let anyone keep an address locked out."""
    otp_id = request_otp(client, EMAIL).json()["otp_id"]
    clock.advance(601)
    for _ in range(10):
        assert _verify(client, otp_id, "000000").json()["code"] == "otp_invalid"
    r = request_otp(client, EMAIL)
    assert r.status_code == 202, r.text
    assert _verify(client, r.json()["otp_id"], last_code(db_path)).status_code == 200


def test_global_caps_count_only_codes_sent_and_survive_restart(make_client, db_path, clock):
    from app.core import otp as otp_core

    a = make_client(rate_limit_profile="demo")
    # Requests refused by the per-address gap spend nothing from the global cap.
    for i in range(otp_core.GLOBAL_SENDS_PER_HOUR):
        xff = {"X-Forwarded-For": f"10.8.{i // 40}.{i % 40}"}
        assert request_otp(a, f"cap{i}@iiitd.ac.in", headers=xff).status_code == 202
        assert request_otp(a, f"cap{i}@iiitd.ac.in", headers=xff).status_code == 429
    b = make_client(rate_limit_profile="demo")  # a restart: in-memory limits are empty
    r = request_otp(b, "one.more@iiitd.ac.in", headers={"X-Forwarded-For": "10.9.9.9"})
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"
    assert 1 <= int(r.headers["Retry-After"]) <= 3600
    conn = sqlite3.connect(db_path)
    assert conn.execute(
        "SELECT count(*) FROM audit_log WHERE event = 'rate_limit_global'"
    ).fetchone()[0] == 1


class _LockProbe:
    """Sends by writing to the database from another connection: that only works
    if the request no longer holds the write lock."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        self.ok = False

    def send(self, to, code, message, now) -> None:
        other = sqlite3.connect(self.db_path, timeout=0.2, isolation_level=None)
        try:
            other.execute("BEGIN IMMEDIATE")
            other.execute("ROLLBACK")
            self.ok = True
        finally:
            other.close()


def test_mail_is_sent_after_the_write_lock_is_released(make_client, db_path):
    probe = _LockProbe(db_path)
    c = make_client(mail_outbox=MailOutbox(probe, "PixelProof <x@example.org>", threaded=False))
    assert request_otp(c, EMAIL).status_code == 202
    assert probe.ok
