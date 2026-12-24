"""Schema: STRICT types, CHECKs, unique constraints, the one-active-key index and
the append-only / immutable triggers."""

from __future__ import annotations

import sqlite3

import pytest

from app.db.conn import SCHEMA_VERSION, check_pragmas, connect, schema_version, transaction
from app.db.migrate import discover, migrate

CID = "11111111-1111-4111-8111-111111111111"
CID2 = "22222222-2222-4222-8222-222222222222"
KEY = "KEY_AAAAAAAAAAAA"
KEY2 = "KEY_BBBBBBBBBBBB"


@pytest.fixture
def conn(db_path):
    c = connect(db_path)
    c.execute(
        "INSERT INTO creators (creator_id, email_hash, email_hint, creator_code, display_mode,"
        " display_name, status, created_at, updated_at) VALUES (?, zeroblob(32),"
        " 'k***@iiitd.ac.in', 'ABC123', 'hidden', NULL, 'active', 0, 0)",
        (CID,),
    )
    c.execute(
        "INSERT INTO keys (key_id, creator_id, alg, public_key, status, created_at)"
        " VALUES (?, ?, 'ed25519', randomblob(32), 'active', 0)",
        (KEY, CID),
    )
    c.execute(
        "INSERT INTO records (photo_id, creator_id, key_id, image_sha256, phash_alg, phash, width,"
        " height, wm_version, signed_at, received_at, signature) VALUES ('9f3a1c20b7d84e55', ?, ?,"
        " randomblob(32), 'dhash64', randomblob(8), 10, 10, 1, 0, 0, randomblob(64))",
        (CID, KEY),
    )
    yield c
    c.close()


def raises(conn, sql, params=(), match=None):
    with pytest.raises(sqlite3.IntegrityError, match=match):
        conn.execute(sql, params)


def test_schema_version_and_pragmas(conn):
    assert schema_version(conn) == SCHEMA_VERSION == discover()[-1][0]
    assert check_pragmas(conn) == []


def test_check_pragmas_reports_problems(tmp_path):
    raw = sqlite3.connect(str(tmp_path / "raw.db"), timeout=0)
    raw.execute("PRAGMA synchronous = OFF")
    problems = check_pragmas(raw)
    assert len(problems) == 5
    assert "recursive_triggers is off" in problems


def test_all_tables_strict(conn):
    names = [r[0] for r in conn.execute("SELECT name FROM sqlite_schema WHERE type='table'")]
    for name in (
        "creators",
        "keys",
        "records",
        "otp_challenges",
        "email_locks",
        "onboarding_tokens",
        "request_nonces",
        "audit_log",
        "mock_mail",
    ):
        assert name in names
        assert (
            conn.execute("SELECT strict FROM pragma_table_list WHERE name=?", (name,)).fetchone()[0]
            == 1
        )


def test_strict_rejects_wrong_types(conn):
    raises(conn, "UPDATE creators SET created_at = 'yesterday' WHERE creator_id = ?", (CID,))


def test_records_no_delete(conn):
    raises(conn, "DELETE FROM records", match="append-only")


@pytest.mark.parametrize(
    "assignment",
    [
        "width = 11",
        "signature = randomblob(64)",
        "key_id = 'KEY_AAAAAAAAAAAA', width = 12",
        "received_at = 5",
        "photo_id = '1234567890abcdef'",
    ],
)
def test_records_append_only(conn, assignment):
    raises(conn, f"UPDATE records SET {assignment}", match="append-only")


def test_records_only_active_to_unpublished(conn):
    conn.execute("UPDATE records SET status = 'unpublished'")
    raises(conn, "UPDATE records SET status = 'active'", match="append-only")
    raises(conn, "UPDATE records SET status = 'unpublished'", match="append-only")


def test_records_insert_requires_active_own_key(conn):
    conn.execute(
        "INSERT INTO creators (creator_id, email_hash, creator_code, created_at, updated_at)"
        " VALUES (?, randomblob(32), 'XYZ789', 0, 0)",
        (CID2,),
    )
    sql = (
        "INSERT INTO records (photo_id, creator_id, key_id, image_sha256, width, height,"
        " wm_version, signed_at, received_at, signature) VALUES ('1234567890abcdef', ?, ?,"
        " randomblob(32), 1, 1, 1, 0, 0, randomblob(64))"
    )
    raises(conn, sql, (CID2, KEY), match="key must be active")


@pytest.mark.parametrize(
    "col,val",
    [
        ("photo_id", "'0000000000000000'"),
        ("photo_id", "'ffffffffffffffff'"),
        ("photo_id", "'9F3A1C20B7D84E55'"),
        ("width", "0"),
        ("height", "20001"),
        ("wm_version", "0"),
        ("signature", "randomblob(63)"),
        ("image_sha256", "randomblob(31)"),
    ],
)
def test_records_checks(conn, col, val):
    cols = {
        "photo_id": "'1234567890abcdef'",
        "creator_id": f"'{CID}'",
        "key_id": f"'{KEY}'",
        "image_sha256": "randomblob(32)",
        "width": "1",
        "height": "1",
        "wm_version": "1",
        "signed_at": "0",
        "received_at": "0",
        "signature": "randomblob(64)",
    }
    cols[col] = val
    raises(conn, f"INSERT INTO records ({', '.join(cols)}) VALUES ({', '.join(cols.values())})")


def test_phash_pair_check(conn):
    raises(
        conn,
        "INSERT INTO records (photo_id, creator_id, key_id, image_sha256, phash_alg, width,"
        " height, wm_version, signed_at, received_at, signature) VALUES ('1234567890abcdef',"
        " ?, ?, randomblob(32), 'dhash64', 1, 1, 1, 0, 0, randomblob(64))",
        (CID, KEY),
    )


def test_unique_photo_and_hash(conn):
    sha = conn.execute("SELECT image_sha256 FROM records").fetchone()[0]
    raises(
        conn,
        "INSERT INTO records (photo_id, creator_id, key_id, image_sha256, width, height,"
        " wm_version, signed_at, received_at, signature) VALUES ('1234567890abcdef', ?, ?, ?,"
        " 1, 1, 1, 0, 0, randomblob(64))",
        (CID, KEY, sha),
        match="UNIQUE",
    )
    raises(
        conn,
        "INSERT INTO records (photo_id, creator_id, key_id, image_sha256, width, height,"
        " wm_version, signed_at, received_at, signature) VALUES ('9f3a1c20b7d84e55', ?, ?,"
        " randomblob(32), 1, 1, 1, 0, 0, randomblob(64))",
        (CID, KEY),
        match="UNIQUE",
    )


def test_one_active_key_per_creator(conn):
    raises(
        conn,
        "INSERT INTO keys (key_id, creator_id, alg, public_key, status, created_at)"
        " VALUES (?, ?, 'ed25519', randomblob(32), 'active', 0)",
        (KEY2, CID),
        match="UNIQUE",
    )
    with transaction(conn):
        conn.execute("UPDATE keys SET status='revoked', revoked_at=1, revoke_reason='lost'")
        conn.execute(
            "INSERT INTO keys (key_id, creator_id, alg, public_key, status, created_at)"
            " VALUES (?, ?, 'ed25519', randomblob(32), 'active', 1)",
            (KEY2, CID),
        )
    assert conn.execute("SELECT count(*) FROM keys WHERE creator_id=?", (CID,)).fetchone()[0] == 2


def test_unique_public_key(conn):
    pk = conn.execute("SELECT public_key FROM keys").fetchone()[0]
    conn.execute(
        "INSERT INTO creators (creator_id, creator_code, created_at, updated_at)"
        " VALUES (?, 'XYZ789', 0, 0)",
        (CID2,),
    )
    raises(
        conn,
        "INSERT INTO keys (key_id, creator_id, alg, public_key, created_at)"
        " VALUES (?, ?, 'ed25519', ?, 0)",
        (KEY2, CID2, pk),
        match="UNIQUE",
    )


def test_key_guards(conn):
    raises(conn, "DELETE FROM keys", match="cannot be deleted")
    raises(conn, "UPDATE keys SET public_key = randomblob(32)", match="only an active key")
    raises(conn, "UPDATE keys SET status = 'revoked'")  # revoked_at/reason required
    raises(conn, "UPDATE keys SET status='revoked', revoked_at=1, revoke_reason='bored'")
    conn.execute("UPDATE keys SET status='revoked', revoked_at=1, revoke_reason='compromised'")
    raises(
        conn,
        "UPDATE keys SET status='active', revoked_at=NULL, revoke_reason=NULL",
        match="only an active key",
    )
    raises(
        conn,
        "INSERT INTO keys (key_id, creator_id, alg, public_key, created_at)"
        " VALUES ('KEY_ILOU00000000', ?, 'ed25519', randomblob(32), 0)",
        (CID,),
    )
    raises(
        conn,
        "INSERT INTO keys (key_id, creator_id, alg, public_key, created_at)"
        " VALUES (?, ?, 'ed25519', randomblob(33), 0)",
        (KEY2, CID),
    )


def test_creator_checks(conn):
    raises(conn, "UPDATE creators SET display_mode='named'")  # name required when named
    raises(conn, "UPDATE creators SET display_name='x'")  # name only when named
    raises(conn, "UPDATE creators SET status='deleted'")  # email hash must be cleared
    raises(conn, "UPDATE creators SET email_hint=?", ("a\nb",))  # printable ASCII only
    raises(conn, "UPDATE creators SET email_hint=?", ("x" * 81,))
    raises(conn, "UPDATE creators SET creator_code='ABCDEI'")
    raises(conn, "UPDATE creators SET display_mode='named', display_name=?", ("x" * 41,))
    conn.execute("UPDATE creators SET display_mode='named', display_name='Asha'")
    conn.execute(
        "UPDATE creators SET status='deleted', email_hash=NULL, email_hint='',"
        " display_mode='hidden', display_name=NULL"
    )


def test_foreign_keys_enforced(conn):
    raises(
        conn,
        "INSERT INTO keys (key_id, creator_id, alg, public_key, created_at)"
        " VALUES (?, 'nobody-nobody-nobody-nobody-nobody00', 'ed25519', randomblob(32), 0)",
        (KEY2,),
        match="FOREIGN KEY",
    )


def test_audit_log_immutable_with_retention(conn):
    conn.execute(
        "INSERT INTO audit_log (ts, event) VALUES (strftime('%s','now'), 'record_created')"
    )
    conn.execute("INSERT INTO audit_log (ts, event) VALUES (0, 'record_created')")
    raises(conn, "UPDATE audit_log SET event='otp_locked'", match="immutable")
    raises(conn, "DELETE FROM audit_log", match="immutable")
    conn.execute("DELETE FROM audit_log WHERE ts = 0")  # past 90 days
    raises(conn, "INSERT INTO audit_log (ts, event) VALUES (0, 'something_else')")


def test_nonce_pk(conn):
    conn.execute("INSERT INTO request_nonces VALUES (?, 'AAECAwQFBgcICQoLDA0ODw', 0)", (KEY,))
    raises(
        conn,
        "INSERT INTO request_nonces VALUES (?, 'AAECAwQFBgcICQoLDA0ODw', 1)",
        (KEY,),
        match="UNIQUE",
    )


def test_transaction_rolls_back(conn):
    with pytest.raises(RuntimeError), transaction(conn):
        conn.execute("UPDATE records SET status='unpublished'")
        raise RuntimeError
    assert conn.execute("SELECT status FROM records").fetchone()[0] == "active"


def test_migration_failure_rolls_back(tmp_path):
    d = tmp_path / "mig"
    d.mkdir()
    (d / "0001_ok.sql").write_text("CREATE TABLE a (x INTEGER) STRICT;")
    (d / "0002_bad.sql").write_text(
        "CREATE TABLE b (x INTEGER) STRICT; INSERT INTO nope VALUES (1);"
    )
    p = str(tmp_path / "x.db")
    with pytest.raises(sqlite3.OperationalError):
        migrate(p, d)
    c = sqlite3.connect(p)
    assert c.execute("PRAGMA user_version").fetchone()[0] == 1
    assert c.execute("SELECT count(*) FROM sqlite_schema WHERE name='b'").fetchone()[0] == 0


def test_migration_numbering_gap_rejected(tmp_path):
    d = tmp_path / "mig"
    d.mkdir()
    (d / "0001_a.sql").write_text("")
    (d / "0003_c.sql").write_text("")
    with pytest.raises(RuntimeError, match="numbered"):
        discover(d)


def test_migrations_dir_override(tmp_path, monkeypatch):
    from app.db import migrate as m

    monkeypatch.setenv("PXP_MIGRATIONS_DIR", str(tmp_path))
    assert m.migrations_dir() == tmp_path


def test_v1_to_v2_keeps_creators_keys_and_records(tmp_path):
    """0002 rebuilds `creators` (phone -> email) under existing keys and records."""
    import shutil

    from app.db.migrate import migrations_dir

    v1 = tmp_path / "v1"
    v1.mkdir()
    shutil.copy(migrations_dir() / "0001_init.sql", v1)
    p = str(tmp_path / "old.db")
    assert migrate(p, v1) == (0, 1)
    c = connect(p)
    c.execute(
        "INSERT INTO creators (creator_id, phone_hash, phone_last4, creator_code, display_mode,"
        " display_name, created_at, updated_at) VALUES (?, randomblob(32), '3210', 'KM7F2A',"
        " 'named', 'Kabir', 1, 1)",
        (CID,),
    )
    c.execute(
        "INSERT INTO keys (key_id, creator_id, alg, public_key, status, created_at)"
        " VALUES (?, ?, 'ed25519', randomblob(32), 'active', 1)",
        (KEY, CID),
    )
    c.execute("INSERT INTO mock_sms (phone, code, body, created_at) VALUES ('+1', '1', 'b', 1)")
    c.close()

    assert migrate(p) == (1, 2)
    c = connect(p)
    assert c.execute("PRAGMA foreign_key_check").fetchall() == []
    assert c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    row = c.execute("SELECT creator_code, display_name, email_hash, email_hint FROM creators")
    assert tuple(row.fetchone()) == ("KM7F2A", "Kabir", None, "")
    assert c.execute("SELECT count(*) FROM keys WHERE creator_id = ?", (CID,)).fetchone()[0] == 1
    tables = {r[0] for r in c.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
    assert {"email_locks", "mock_mail"} <= tables
    assert not {"phone_locks", "mock_sms", "creators_v2"} & tables
    # Enforcement is back on for normal connections after the migration.
    raises(
        c,
        "INSERT INTO keys (key_id, creator_id, alg, public_key, status, created_at)"
        " VALUES ('KEY_BBBBBBBBBBBB', ?, 'ed25519', randomblob(32), 'active', 1)",
        ("z" * 36,),
    )


def test_migration_with_dangling_reference_rolls_back(tmp_path):
    d = tmp_path / "mig"
    d.mkdir()
    (d / "0001_a.sql").write_text(
        "CREATE TABLE p (id INTEGER PRIMARY KEY) STRICT;"
        " CREATE TABLE c (pid INTEGER REFERENCES p (id)) STRICT;"
    )
    (d / "0002_b.sql").write_text("INSERT INTO c VALUES (42);")
    p = str(tmp_path / "x.db")
    with pytest.raises(sqlite3.IntegrityError, match="foreign key"):
        migrate(p, d)
    c = sqlite3.connect(p)
    assert c.execute("PRAGMA user_version").fetchone()[0] == 1
    assert c.execute("SELECT count(*) FROM c").fetchone()[0] == 0
