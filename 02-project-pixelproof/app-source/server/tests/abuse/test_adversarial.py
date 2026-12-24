"""Regression tests from the adversarial review (one test per proven defect).

Races are reproduced deterministically: a hook runs the competing request (or its
committed effect) at the exact point where the original code had a check-then-act
gap. tests/abuse/test_live_races.py repeats the important ones against a real
uvicorn process with threads.
"""

from __future__ import annotations

import base64
import os
import sqlite3

import pytest

import app.api.keys as keys_api
import app.api.records as records_api
import app.deps as deps
from admin import pxp_admin
from app.core.limits import RateLimits
from app.core.otp import normalise_email
from app.db.conn import check_pragmas, connect, transaction
from app.db.queries import insert_key, revoke_active_keys
from tests.helpers import Device, FakeClock, dumps, register, request_otp, signed

# ---------------------------------------------------------------- email input


@pytest.mark.parametrize(
    "email", ["kabir१@iiitd.ac.in", "k\u0430bir@iiitd.ac.in", "kabir@iiitd.ac.in\u200b"]
)
def test_email_with_non_ascii_is_422_not_500(client, email):
    r = request_otp(client, email)
    assert r.status_code == 422, r.text
    assert r.json()["code"] == "validation_error"


def test_case_variant_is_the_same_address(client, db_path, clock):
    # A spelling variant must hit the same per-address limits, not a fresh budget.
    assert normalise_email("KABIR@IIITD.AC.IN", ("iiitd.ac.in",)) == "kabir@iiitd.ac.in"
    assert request_otp(client, "kabir@iiitd.ac.in").status_code == 202
    r = request_otp(client, "Kabir@IIITD.ac.in")
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"


# ------------------------------------------------------------- record races


def test_identical_record_retry_racing_first_insert_is_idempotent(
    client, db_path, device, monkeypatch
):
    """A retry that passed the duplicate check before the first attempt committed
    must still get the idempotent 200, not 409 hash_exists."""
    register(client, db_path, device)
    rec = device.record()
    real_verify = records_api.ed25519_verify
    first: dict[str, object] = {}

    def verify_then_let_first_attempt_commit(*args):
        ok = real_verify(*args)
        if not first:
            first["r"] = None  # guard against recursion
            first["r"] = signed(client, device, "POST", "/v1/records", rec)
        return ok

    monkeypatch.setattr(records_api, "ed25519_verify", verify_then_let_first_attempt_commit)
    retry = signed(client, device, "POST", "/v1/records", rec)
    first_r = first["r"]
    assert first_r.status_code == 201, first_r.text
    assert retry.status_code == 200, retry.text
    assert retry.json() == first_r.json()


# ------------------------------------------------------- revoked-key TOCTOU


def _recover_out_of_band(db_path: str, creator_key_id: str) -> str:
    """The DB effect of a concurrent POST /keys/replace with a recovery token."""
    conn = connect(db_path)
    try:
        with transaction(conn):
            cid = conn.execute(
                "SELECT creator_id FROM keys WHERE key_id = ?", (creator_key_id,)
            ).fetchone()["creator_id"]
            revoke_active_keys(conn, cid, "lost", 0)
            return insert_key(conn, cid, Device().public_raw, 0)
    finally:
        conn.close()


def test_signed_key_replace_by_key_revoked_mid_request_is_refused(
    client, db_path, device, monkeypatch
):
    """The owner recovers (revoking the stolen key) while a thief's signed replace
    is in flight: the thief must not revoke the recovery key and install theirs."""
    register(client, db_path, device)
    real = keys_api.verify_signature
    recovered: dict[str, str] = {}

    def verify_then_recovery_commits(request, conn):
        caller = real(request, conn)
        recovered["key_id"] = _recover_out_of_band(db_path, caller.key_id)
        return caller

    monkeypatch.setattr(keys_api, "verify_signature", verify_then_recovery_commits)
    thief_new = Device()
    h_nonce = base64.urlsafe_b64encode(os.urandom(16)).decode().rstrip("=")
    body = {
        "alg": "ed25519",
        "public_key": thief_new.public_b64,
        "pop_signature": thief_new.pop(h_nonce),
    }
    r = signed(client, device, "POST", "/v1/keys/replace", body, nonce=h_nonce)
    assert r.status_code == 403, r.text
    assert r.json()["code"] == "key_revoked"
    conn = sqlite3.connect(db_path)
    active = conn.execute("SELECT key_id FROM keys WHERE status = 'active'").fetchall()
    assert active == [(recovered["key_id"],)]


def test_account_delete_by_key_revoked_mid_request_is_refused(client, db_path, device, monkeypatch):
    register(client, db_path, device)
    real = deps.verify_signature

    def verify_then_recovery_commits(request, conn):
        caller = real(request, conn)
        _recover_out_of_band(db_path, caller.key_id)
        return caller

    monkeypatch.setattr(deps, "verify_signature", verify_then_recovery_commits)
    r = signed(client, device, "DELETE", "/v1/creators/me")
    assert r.status_code == 403 and r.json()["code"] == "key_revoked"
    conn = sqlite3.connect(db_path)
    assert conn.execute("SELECT status FROM creators").fetchone() == ("active",)


def test_unpublish_by_key_revoked_mid_request_is_refused(client, db_path, device, monkeypatch):
    register(client, db_path, device)
    rec = device.record()
    assert signed(client, device, "POST", "/v1/records", rec).status_code == 201
    real = deps.verify_signature

    def verify_then_recovery_commits(request, conn):
        caller = real(request, conn)
        _recover_out_of_band(db_path, caller.key_id)
        return caller

    monkeypatch.setattr(deps, "verify_signature", verify_then_recovery_commits)
    r = signed(client, device, "DELETE", f"/v1/records/{rec['photo_id']}")
    assert r.status_code == 403 and r.json()["code"] == "key_revoked"
    assert client.get(f"/v1/records/{rec['photo_id']}").status_code == 200


# ----------------------------------------------------------- rate-limit keys


def test_ipv6_addresses_in_one_slash64_share_ip_limits(client):
    """One host owns a whole /64; per-address keys let it rotate past every IP limit."""
    for i in range(10):
        r = client.post(
            "/v1/otp/request",
            json={"email": f"v6user{i:05d}@iiitd.ac.in"},
            headers={"X-Forwarded-For": f"2001:db8:1:2::{i + 1:x}"},
        )
        assert r.status_code == 202, r.text
    r = client.post(
        "/v1/otp/request",
        json={"email": "v6user99@iiitd.ac.in"},
        headers={"X-Forwarded-For": "2001:db8:1:2:ffff:ffff:ffff:fffe"},
    )
    assert r.status_code == 429
    r = client.post(
        "/v1/otp/request",
        json={"email": "v6user98@iiitd.ac.in"},
        headers={"X-Forwarded-For": "2001:db8:1:3::1"},
    )
    assert r.status_code == 202


def test_ipv4_mapped_ipv6_is_the_same_client_as_ipv4(client):
    for xff in ["10.0.0.7"] * 3 + ["::ffff:10.0.0.7"] * 2:
        r = client.post("/v1/creators", json={}, headers={"X-Forwarded-For": xff})
        assert r.status_code == 401
    r = client.post("/v1/creators", json={}, headers={"X-Forwarded-For": "::ffff:10.0.0.7"})
    assert r.status_code == 429


def test_rate_limiter_forgets_idle_clients():
    """Counters for clients that never return must not accumulate forever."""
    clock = FakeClock()
    limits = RateLimits(clock)
    for i in range(3000):
        ip = f"10.1.{i // 250}.{i % 250}"
        limits.hit("everything", ip)
        limits.hit("record_get_ip", ip)
    for i in range(50):
        ip = f"10.2.0.{i}"
        for _ in range(20):
            limits.record_miss(ip)
    assert len(limits._miss_blocks) == 50
    clock.advance(3600)
    limits.hit("everything", "192.0.2.1")
    storage = limits.engine.storage
    assert len(storage._events) <= 1
    assert len(limits._miss_blocks) == 0


# ---------------------------------------------------------------- input


@pytest.mark.parametrize(
    "raw",
    [
        b"99999999999999999999999.1",
        b"1.99999999999999999999999",
        b"9223372036854775808.1",
    ],
)
def test_cursor_with_out_of_range_numbers_is_422(client, db_path, device, raw):
    register(client, db_path, device)
    cur = base64.urlsafe_b64encode(raw).decode().rstrip("=")
    r = signed(client, device, "GET", f"/v1/records?cursor={cur}")
    assert r.status_code == 422, r.text
    assert r.json()["code"] == "validation_error"


def test_unknown_field_names_are_not_echoed(client):
    r = client.post(
        "/v1/otp/request", json={"email": "kabir@iiitd.ac.in", "victim@iiitd.ac.in": 1}
    )
    assert r.status_code == 422
    assert "victim" not in r.text
    # Ordinary field-name typos are still named, which keeps errors useful.
    r = client.post("/v1/otp/request", json={"email": "kabir@iiitd.ac.in", "emial": 1})
    assert "emial" in r.json()["detail"]


@pytest.mark.parametrize(
    "name",
    [
        "ㅤ",  # Hangul filler: renders as nothing
        "⠀⠀",  # braille blank
        "́́",  # only combining marks
        "́Kabir",  # leading mark attaches to the UI text before it
        "a" + "́" * 39,  # "Zalgo" overflow
        "KabirㅤMehta",
    ],
)
def test_invisible_or_overflowing_display_names_rejected(client, db_path, device, name):
    register(client, db_path, device)
    r = signed(
        client, device, "PATCH", "/v1/creators/me", {"display_mode": "named", "display_name": name}
    )
    assert r.status_code == 422, r.text


@pytest.mark.parametrize(
    "name", ["José Ünal", "क्षत्रिय", "Nguyễn Văn An", "📷 Kabir", "สมชาย", "محمد", "བསྒྲུབས"]
)
def test_real_world_display_names_still_accepted(client, db_path, device, name):
    register(client, db_path, device)
    r = signed(
        client, device, "PATCH", "/v1/creators/me", {"display_mode": "named", "display_name": name}
    )
    assert r.status_code == 200, r.text


# ---------------------------------------------------------------- HTTP surface


@pytest.mark.parametrize(
    "path", ["/v1/records/", "/v1/creators/me/", "/v1/records/9f3a1c20b7d84e55/"]
)
def test_trailing_slash_is_a_plain_404_not_a_redirect(client, path):
    r = client.get(path, follow_redirects=False)
    assert r.status_code == 404
    assert "location" not in r.headers
    assert r.json()["code"] == "not_found"


# ---------------------------------------------------------------- data integrity


def test_insert_or_replace_cannot_bypass_append_only_triggers(client, db_path, device):
    register(client, db_path, device)
    rec = device.record()
    assert signed(client, device, "POST", "/v1/records", rec).status_code == 201
    conn = connect(db_path)
    assert check_pragmas(conn) == []
    try:
        audit_id, ts = conn.execute("SELECT id, ts FROM audit_log LIMIT 1").fetchone()
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT OR REPLACE INTO audit_log (id, ts, event) VALUES (?, ?, 'otp_locked')",
                (audit_id, ts),
            )
        row = conn.execute("SELECT * FROM records").fetchone()
        cols = row.keys()
        values = [row[c] for c in cols]
        values[cols.index("width")] = 1
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                f"REPLACE INTO records ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                values,
            )
        key = conn.execute("SELECT * FROM keys").fetchone()
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "REPLACE INTO keys (key_id, creator_id, alg, public_key, status, created_at)"
                " VALUES (?, ?, 'ed25519', ?, 'active', 1)",
                (key["key_id"], key["creator_id"], os.urandom(32)),
            )
        assert conn.execute("SELECT width FROM records").fetchone()[0] == rec["width"]
    finally:
        conn.close()


def test_backup_keep_must_be_positive(db_path, tmp_path):
    with pytest.raises(SystemExit):
        pxp_admin.main(["--db", db_path, "backup", "--out", str(tmp_path / "b"), "--keep", "0"])
    assert not list((tmp_path / "b").glob("*.db")) if (tmp_path / "b").exists() else True


def test_backup_file_is_never_readable_by_others(db_path, tmp_path, monkeypatch):
    seen: dict[str, int] = {}
    real_connect = pxp_admin.connect

    class Spy:
        def __init__(self, conn: sqlite3.Connection) -> None:
            self._conn = conn

        def backup(self, dest: sqlite3.Connection, **kw: object) -> None:
            path = dest.execute("PRAGMA database_list").fetchone()[2]
            seen["mode"] = os.stat(path).st_mode & 0o777
            self._conn.backup(dest, **kw)

        def __getattr__(self, name: str) -> object:
            return getattr(self._conn, name)

    monkeypatch.setattr(pxp_admin, "connect", lambda p: Spy(real_connect(p)))
    old = os.umask(0o022)
    try:
        assert pxp_admin.main(["--db", db_path, "backup", "--out", str(tmp_path / "b")]) == 0
    finally:
        os.umask(old)
    assert seen["mode"] & 0o077 == 0, oct(seen["mode"])


def test_body_is_hashed_as_received(client, db_path, device):
    # Sanity for the review: the signed hash covers the exact bytes, so a
    # re-serialised (whitespace-changed) body is a different request.
    register(client, db_path, device)
    rec = device.record()
    raw = dumps(rec)
    h = device.headers("POST", "/v1/records", raw)
    spaced = raw.replace(b",", b", ", 1)
    r = client.post("/v1/records", content=spaced, headers=h)
    assert r.json()["code"] == "invalid_signature"


# ------------------------------------------------------- remaining findings


def test_signed_at_with_non_ascii_digits_rejected(client, db_path, device):
    """Pydantic and Python `\\d` match other scripts' digits; the stored time would
    re-render as ASCII, so the record could never be verified or replayed."""
    register(client, db_path, device)
    rec = device.record(signed_at="٢٠٢٦-١٠-١٨T١٠:٤٢:٠٠Z")
    r = signed(client, device, "POST", "/v1/records", rec)
    assert r.status_code == 422, r.text


def test_account_deletion_removes_otp_rows_linking_the_address(client, db_path, device):
    """Deleting an account clears creators.email_hash, but challenges, tokens and
    lock rows kept the same hash for up to 24 h (until purge), re-linking it."""
    from app.core.otp import email_hash

    register(client, db_path, device, email="kabir.mehta@iiitd.ac.in")
    ph = email_hash(b"p" * 32, "kabir.mehta@iiitd.ac.in")
    assert signed(client, device, "DELETE", "/v1/creators/me").status_code == 204
    conn = sqlite3.connect(db_path)
    for table in ("otp_challenges", "onboarding_tokens", "email_locks"):
        n = conn.execute(f"SELECT count(*) FROM {table} WHERE email_hash = ?", (ph,)).fetchone()
        assert n == (0,), table
    assert conn.execute(
        "SELECT count(*) FROM creators WHERE email_hash IS NOT NULL OR email_hint <> ''"
    ).fetchone() == (0,)


def test_account_deletion_keeps_sends_in_the_global_count(client, db_path, device):
    """Deleting the account unlinks its challenge rows instead of deleting them:
    they are the global send count, so request -> sign up -> delete loops cannot
    mail past the daily cap."""
    register(client, db_path, device, email="loop.user@iiitd.ac.in")
    conn = sqlite3.connect(db_path)
    sent = conn.execute("SELECT count(*) FROM otp_challenges").fetchone()[0]
    assert signed(client, device, "DELETE", "/v1/creators/me").status_code == 204
    assert conn.execute("SELECT count(*) FROM otp_challenges").fetchone()[0] == sent
    assert conn.execute(
        "SELECT count(*) FROM otp_challenges WHERE email_hint <> ''"
    ).fetchone()[0] == 0


def test_restore_check_handles_paths_with_uri_characters(db_path, tmp_path, capsys):
    import shutil

    odd = tmp_path / "back#up?x%41.db"
    shutil.copy(db_path, odd)
    assert pxp_admin.main(["--db", db_path, "restore", str(odd), "--check"]) == 0
    assert "integrity ok" in capsys.readouterr().out


def test_failed_backup_copy_is_removed(db_path, tmp_path, monkeypatch, capsys):
    """A copy that fails integrity_check must not stay in the folder, where it
    would count toward --keep and push out good backups."""
    monkeypatch.setattr(pxp_admin, "_integrity_ok", lambda path: False)
    out = tmp_path / "b"
    assert pxp_admin.main(["--db", db_path, "backup", "--out", str(out)]) == 1
    assert list(out.glob("*.db")) == []


def test_ipv6_zone_id_in_forwarded_for_is_harmless(client):
    r = client.get("/v1/time", headers={"X-Forwarded-For": "fe80::1%eth0"})
    assert r.status_code == 200
