"""pxp-admin CLI."""

from __future__ import annotations

import os
import shutil
import sqlite3
import time

import pytest

from admin import pxp_admin
from admin.pxp_admin import main
from app.db.conn import connect
from tests.helpers import register, signed


@pytest.fixture
def populated(client, db_path, device):
    register(client, db_path, device)
    rec = device.record()
    signed(client, device, "POST", "/v1/records", rec)
    return {"key_id": device.key_id, "photo_id": rec["photo_id"]}


def run(db_path, *argv):
    return main(["--db", db_path, *argv])


def test_migrate(tmp_path, capsys):
    p = str(tmp_path / "new.db")
    assert run(p, "migrate") == 0
    assert "0 -> 2" in capsys.readouterr().out
    assert run(p, "migrate") == 0
    assert "2 -> 2" in capsys.readouterr().out


def test_db_path_from_env(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "env.db"))
    assert main(["migrate"]) == 0
    monkeypatch.delenv("DB_PATH")
    with pytest.raises(SystemExit):
        main(["migrate"])


def test_stats(db_path, populated, capsys, monkeypatch, clock):
    # Fixtures run on a fixed clock; the CLI reads the wall clock for "last 24h".
    monkeypatch.setattr("time.time", lambda: clock.now + 60)
    assert run(db_path, "stats") == 0
    out = capsys.readouterr().out
    assert "creators active=1" in out and "records active=1" in out
    assert "key_registered" in out
    assert populated["photo_id"] not in out


def test_revoke_key(db_path, populated, capsys, client):
    assert run(db_path, "revoke-key", populated["key_id"], "--reason", "compromised") == 0
    conn = sqlite3.connect(db_path)
    row = conn.execute("SELECT status, revoke_reason FROM keys").fetchone()
    assert row == ("revoked", "compromised")
    assert (
        conn.execute("SELECT count(*) FROM audit_log WHERE event='key_revoked'").fetchone()[0] == 1
    )
    assert run(db_path, "revoke-key", populated["key_id"], "--reason", "compromised") == 0
    assert "already" in capsys.readouterr().out
    assert run(db_path, "revoke-key", "KEY_000000000000", "--reason", "lost") == 1
    assert run(db_path, "revoke-key", "nope", "--reason", "lost") == 2
    with pytest.raises(SystemExit):
        run(db_path, "revoke-key", populated["key_id"], "--reason", "whatever")


def test_unpublish(db_path, populated, client):
    pid = populated["photo_id"]
    assert run(db_path, "unpublish", pid, "--reason", "abuse report") == 0
    assert client.get(f"/v1/records/{pid}").status_code == 404
    assert run(db_path, "unpublish", pid, "--reason", "again") == 0
    assert run(db_path, "unpublish", "1234567890abcdef", "--reason", "x") == 1
    assert run(db_path, "unpublish", "zz", "--reason", "x") == 2
    conn = sqlite3.connect(db_path)
    details = [r[0] for r in conn.execute("SELECT detail FROM audit_log WHERE detail IS NOT NULL")]
    assert all(pid not in d for d in details)


def test_backup_and_restore_check(db_path, populated, tmp_path, capsys):
    out = tmp_path / "backups"
    for _ in range(3):
        assert run(db_path, "backup", "--out", str(out), "--keep", "2") == 0
        time.sleep(1.01)
    files = sorted(out.glob("pixelproof-*.db"))
    assert len(files) == 2
    assert oct(files[0].stat().st_mode & 0o777) == "0o600"
    assert run(db_path, "restore", str(files[-1]), "--check") == 0
    out_text = capsys.readouterr().out
    assert "integrity ok" in out_text and "records=1" in out_text
    assert run(db_path, "restore", str(files[-1])) == 0
    assert "manual" in capsys.readouterr().out
    assert run(db_path, "restore", str(tmp_path / "missing.db"), "--check") == 1
    bad = tmp_path / "bad.db"
    bad.write_bytes(b"SQLite format 3\x00" + b"\xff" * 4000)
    assert run(db_path, "restore", str(bad), "--check") == 1


def test_restore_check_detects_old_schema(tmp_path):
    p = tmp_path / "old.db"
    c = sqlite3.connect(p)
    for t in ("creators", "keys", "records"):
        c.execute(f"CREATE TABLE {t} (x)")
    c.commit()
    c.close()
    assert main(["--db", str(p), "restore", str(p), "--check"]) == 1


# A backup copied the live database's WAL mode, so checking it left -wal/-shm
# files that --keep never pruned, and a good copy in a read-only folder failed
# restore --check.


def test_backup_is_one_self_contained_file(db_path, tmp_path):
    out = tmp_path / "backups"
    assert run(db_path, "backup", "--out", str(out)) == 0
    (copy,) = out.iterdir()
    header = copy.read_bytes()[:20]
    # Bytes 18 and 19 of the header: 1 = rollback journal, 2 = WAL.
    assert (header[18], header[19]) == (1, 1)


def test_backup_folder_holds_only_the_kept_backups(db_path, tmp_path):
    out = tmp_path / "backups"
    out.mkdir()
    # Left by a version before the fix; pruning must take its side files too.
    old = out / "pixelproof-20000101T000000Z.db"
    shutil.copy(db_path, old)
    for suffix in ("-wal", "-shm"):
        (out / f"{old.name}{suffix}").write_bytes(b"")
    for _ in range(3):
        assert run(db_path, "backup", "--out", str(out), "--keep", "2") == 0
        time.sleep(1.01)
    names = sorted(p.name for p in out.iterdir())
    assert len(names) == 2 and all(n.endswith(".db") for n in names), names


def test_restore_check_passes_in_a_read_only_folder(db_path, tmp_path):
    out = tmp_path / "backups"
    assert run(db_path, "backup", "--out", str(out)) == 0
    (copy,) = out.iterdir()
    usb = tmp_path / "usb"
    usb.mkdir()
    shutil.copy(copy, usb / copy.name)
    os.chmod(usb, 0o500)
    try:
        assert run(db_path, "restore", str(usb / copy.name), "--check") == 0
    finally:
        os.chmod(usb, 0o700)


def test_failed_backup_leaves_nothing_behind(db_path, tmp_path, monkeypatch):
    real_check = pxp_admin._integrity_ok

    def check_then_fail(path):
        real_check(path)  # open the copy exactly as the real check does
        return False

    monkeypatch.setattr(pxp_admin, "_integrity_ok", check_then_fail)
    out = tmp_path / "backups"
    assert run(db_path, "backup", "--out", str(out)) == 1
    assert list(out.iterdir()) == []


def test_backup_files_are_private_under_umask_022(db_path, tmp_path):
    out = tmp_path / "backups"
    old = os.umask(0o022)
    try:
        assert run(db_path, "backup", "--out", str(out)) == 0
    finally:
        os.umask(old)
    assert {oct(p.stat().st_mode & 0o777) for p in out.iterdir()} == {"0o600"}


def test_mail_tail(db_path, client, capsys):
    client.post("/v1/otp/request", json={"email": "kabir.mehta@iiitd.ac.in"})
    assert run(db_path, "mail-tail", "-n", "5") == 0
    out = capsys.readouterr().out
    assert "kabir.mehta@iiitd.ac.in" in out and "code" in out


def test_purge(db_path, populated, capsys):
    conn = connect(db_path)
    old = int(time.time()) - 100 * 86400
    conn.execute(
        "INSERT INTO request_nonces VALUES ('KEY_AAAAAAAAAAAA', 'AAECAwQFBgcICQoLDA0ODw', ?)",
        (old,),
    )
    conn.execute("INSERT INTO audit_log (ts, event) VALUES (?, 'record_created')", (old,))
    conn.execute(
        "INSERT INTO mock_mail (email, code, body, created_at) VALUES ('a@b.c', '1', 'b', ?)",
        (old,),
    )
    conn.close()
    assert run(db_path, "purge") == 0
    out = capsys.readouterr().out
    # The signed request above used the fake 2026 clock, so its nonce is old too.
    assert "request_nonces: purged 0" not in out
    assert "audit_log: purged 1" in out
    assert "mock_mail: purged 0" not in out
    assert (
        sqlite3.connect(db_path).execute("SELECT count(*) FROM request_nonces").fetchone()[0] == 0
    )
    # Records are never purged.
    assert sqlite3.connect(db_path).execute("SELECT count(*) FROM records").fetchone()[0] == 1


def test_backup_never_contains_the_demo_inbox(db_path, client, tmp_path):
    client.post("/v1/otp/request", json={"email": "inbox.secret@iiitd.ac.in"})
    assert sqlite3.connect(db_path).execute("SELECT count(*) FROM mock_mail").fetchone()[0] == 1
    out = tmp_path / "backups"
    assert run(db_path, "backup", "--out", str(out)) == 0
    (copy,) = out.iterdir()
    assert sqlite3.connect(copy).execute("SELECT count(*) FROM mock_mail").fetchone()[0] == 0
    # VACUUM leaves no copy of the deleted rows in free pages.
    assert b"inbox.secret" not in copy.read_bytes()
    # The live inbox is untouched.
    assert sqlite3.connect(db_path).execute("SELECT count(*) FROM mock_mail").fetchone()[0] == 1
