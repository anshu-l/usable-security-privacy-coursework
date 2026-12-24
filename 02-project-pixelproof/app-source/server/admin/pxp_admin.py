"""pxp-admin: operator CLI run over SSH on the VM (docs/PRD.md section 10).

There is no admin HTTP API; everything an operator does goes through here.
"""

from __future__ import annotations

import argparse
import contextlib
import os
import sqlite3
import sys
import time
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote

from app.core.canonical import KEY_ID_RE, is_valid_photo_id
from app.db.conn import SCHEMA_VERSION, connect, schema_version, transaction
from app.db.migrate import migrate

REVOKE_REASONS = ("compromised", "lost", "replaced", "deleted")
KEEP_BACKUPS = 7

# (label, fixed SQL, parameters as offsets subtracted from "now").
STATS_QUERIES = (
    ("creators active", "SELECT count(*) FROM creators WHERE status = 'active'", ()),
    ("creators deleted", "SELECT count(*) FROM creators WHERE status = 'deleted'", ()),
    ("keys active", "SELECT count(*) FROM keys WHERE status = 'active'", ()),
    ("keys revoked", "SELECT count(*) FROM keys WHERE status = 'revoked'", ()),
    ("records active", "SELECT count(*) FROM records WHERE status = 'active'", ()),
    ("records unpublished", "SELECT count(*) FROM records WHERE status = 'unpublished'", ()),
    ("otp sent last 24h", "SELECT count(*) FROM otp_challenges WHERE created_at > ?", (86400,)),
    ("addresses locked now", "SELECT count(*) FROM email_locks WHERE locked_until > ?", (0,)),
)

# (table, fixed SQL, maximum age in seconds). Records and keys are never purged.
PURGE_RULES = (
    ("request_nonces", "DELETE FROM request_nonces WHERE seen_at < ?", 600),
    ("otp_challenges", "DELETE FROM otp_challenges WHERE created_at < ?", 86400),
    ("onboarding_tokens", "DELETE FROM onboarding_tokens WHERE created_at < ?", 86400),
    ("mock_mail", "DELETE FROM mock_mail WHERE created_at < ?", 3600),
    ("audit_log", "DELETE FROM audit_log WHERE ts < ?", 90 * 86400),
)

COUNT_QUERIES = (
    ("creators", "SELECT count(*) FROM creators"),
    ("keys", "SELECT count(*) FROM keys"),
    ("records", "SELECT count(*) FROM records"),
)


def _db_path(args: argparse.Namespace) -> str:
    path = args.db or os.environ.get("DB_PATH")
    if not path:
        raise SystemExit("DB_PATH is not set (use --db or the environment)")
    return path


def _audit(conn: sqlite3.Connection, event: str, creator_id: str | None, detail: str) -> None:
    conn.execute(
        "INSERT INTO audit_log (ts, event, creator_id, ip_hash, request_id, detail)"
        " VALUES (?, ?, ?, NULL, NULL, ?)",
        (int(time.time()), event, creator_id, detail[:200]),
    )


@contextlib.contextmanager
def _private_files() -> Iterator[None]:
    """Files created inside (database, -wal/-shm, backups) start as mode 600; cron
    and sudo usually run with umask 022, and chmod afterwards leaves a window."""
    old = os.umask(0o077)
    try:
        yield
    finally:
        os.umask(old)


def _positive_int(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("must be at least 1")
    return value


def cmd_migrate(args: argparse.Namespace) -> int:
    with _private_files():
        before, after = migrate(_db_path(args))
    print(f"schema version {before} -> {after}")
    return 0


def _ro_uri(path: str) -> str:
    # '#', '?' and '%' in a path would otherwise be parsed as URI syntax and open
    # a different file than the one named.
    return f"file:{quote(str(Path(path).absolute()))}?mode=ro"


def _integrity_ok(path: str) -> bool:
    try:
        conn = sqlite3.connect(_ro_uri(path), uri=True)
        try:
            return conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        finally:
            conn.close()
    except sqlite3.DatabaseError:
        return False


def cmd_backup(args: argparse.Namespace) -> int:
    src_path = _db_path(args)
    out_dir = Path(args.out)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    dest_path = out_dir / f"pixelproof-{stamp}.db"
    with _private_files():
        out_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        src = connect(src_path)
        dest = sqlite3.connect(dest_path)
        try:
            src.backup(dest)
            # The copy inherits WAL mode from the live database. A WAL file can only
            # be read with -wal/-shm beside it: the read-only integrity check below
            # would leave them behind, and the copy could not be checked at all from
            # a read-only folder. A rollback-journal copy is one self-contained file.
            dest.execute("PRAGMA journal_mode=DELETE")
            # The demo inbox holds plain addresses and codes for an hour; backups are
            # kept for days and copied off the machine, so they never carry it.
            # VACUUM rewrites the file, so the deleted rows are not left in free pages.
            if dest.execute(
                "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'mock_mail'"
            ).fetchone():
                dest.execute("DELETE FROM mock_mail")
                dest.commit()
                dest.execute("VACUUM")
        finally:
            dest.close()
            src.close()
    os.chmod(dest_path, 0o600)
    if not _integrity_ok(str(dest_path)):
        print(f"backup {dest_path} FAILED integrity_check (copy removed)", file=sys.stderr)
        _remove_backup(dest_path)
        return 1
    backups = sorted(out_dir.glob("pixelproof-*.db"))
    for old in backups[: max(0, len(backups) - args.keep)]:
        _remove_backup(old)
    print(f"backup ok: {dest_path}")
    return 0


def _remove_backup(path: Path) -> None:
    # Backups written before journal_mode=DELETE above can still have side files.
    for p in (path, Path(f"{path}-wal"), Path(f"{path}-shm")):
        p.unlink(missing_ok=True)


def cmd_restore(args: argparse.Namespace) -> int:
    path = args.file
    if not Path(path).is_file():
        print(f"{path}: no such file", file=sys.stderr)
        return 1
    if not _integrity_ok(path):
        print(f"{path}: integrity_check failed", file=sys.stderr)
        return 1
    conn = sqlite3.connect(_ro_uri(path), uri=True)
    try:
        version = schema_version(conn)
        counts = {name: conn.execute(sql).fetchone()[0] for name, sql in COUNT_QUERIES}
    finally:
        conn.close()
    ok = version == SCHEMA_VERSION
    print(
        f"{path}: integrity ok, schema {version} (expected {SCHEMA_VERSION}), "
        + ", ".join(f"{k}={v}" for k, v in counts.items())
    )
    if not args.check:
        print("restore is manual: stop the service, copy this file to DB_PATH, start the service")
    return 0 if ok else 1


def cmd_stats(args: argparse.Namespace) -> int:
    conn = connect(_db_path(args))
    try:
        now = int(time.time())
        for label, sql, params in STATS_QUERIES:
            value = conn.execute(sql, tuple(now - p for p in params)).fetchone()[0]
            print(f"{label}={value}")
        print("audit events last 24h:")
        for row in conn.execute(
            "SELECT event, count(*) AS n FROM audit_log WHERE ts > ?"
            " GROUP BY event ORDER BY n DESC",
            (now - 86400,),
        ):
            print(f"  {row['event']}: {row['n']}")
    finally:
        conn.close()
    return 0


def cmd_revoke_key(args: argparse.Namespace) -> int:
    if not KEY_ID_RE.match(args.key_id):
        print("not a key id", file=sys.stderr)
        return 2
    conn = connect(_db_path(args))
    try:
        with transaction(conn):
            row = conn.execute(
                "SELECT creator_id, status FROM keys WHERE key_id = ?", (args.key_id,)
            ).fetchone()
            if row is None:
                print("no such key", file=sys.stderr)
                return 1
            if row["status"] != "active":
                print("key already revoked")
                return 0
            conn.execute(
                "UPDATE keys SET status = 'revoked', revoked_at = ?, revoke_reason = ?"
                " WHERE key_id = ?",
                (int(time.time()), args.reason, args.key_id),
            )
            _audit(conn, "key_revoked", row["creator_id"], f"admin {args.key_id} {args.reason}")
    finally:
        conn.close()
    print(f"revoked {args.key_id} ({args.reason})")
    return 0


def cmd_unpublish(args: argparse.Namespace) -> int:
    if not is_valid_photo_id(args.photo_id):
        print("not a photo id", file=sys.stderr)
        return 2
    conn = connect(_db_path(args))
    try:
        with transaction(conn):
            row = conn.execute(
                "SELECT creator_id, status FROM records WHERE photo_id = ?", (args.photo_id,)
            ).fetchone()
            if row is None:
                print("no such record", file=sys.stderr)
                return 1
            if row["status"] == "active":
                conn.execute(
                    "UPDATE records SET status = 'unpublished' WHERE photo_id = ?", (args.photo_id,)
                )
                # The audit log never holds Photo IDs.
                _audit(conn, "record_unpublished", row["creator_id"], f"admin {args.reason}")
    finally:
        conn.close()
    print("record unpublished")
    return 0


def cmd_mail_tail(args: argparse.Namespace) -> int:
    conn = connect(_db_path(args))
    last_id = 0
    try:
        while True:
            rows = conn.execute(
                "SELECT id, email, code, created_at FROM mock_mail WHERE id > ? ORDER BY id",
                (last_id,),
            ).fetchall()
            if not last_id and not args.follow:
                rows = rows[-args.lines :]
            for r in rows:
                ts = datetime.fromtimestamp(r["created_at"], tz=UTC).strftime("%H:%M:%S")
                print(f"{ts}  {r['email']}  code {r['code']}", flush=True)
                last_id = r["id"]
            if not args.follow:
                return 0
            time.sleep(1)
    except KeyboardInterrupt:
        return 0
    finally:
        conn.close()


def cmd_purge(args: argparse.Namespace) -> int:
    conn = connect(_db_path(args))
    now = int(time.time())
    try:
        with transaction(conn):
            for table, sql, age in PURGE_RULES:
                cur = conn.execute(sql, (now - age,))
                print(f"{table}: purged {cur.rowcount}")
            conn.execute(
                "DELETE FROM email_locks WHERE locked_until < ? AND updated_at < ?",
                (now, now - 86400),
            )
    finally:
        conn.close()
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="pxp-admin", description="PixelProof operator CLI")
    p.add_argument("--db", help="database path (default: $DB_PATH)")
    sub = p.add_subparsers(dest="command", required=True)

    sub.add_parser("migrate", help="apply pending SQL migrations").set_defaults(func=cmd_migrate)

    b = sub.add_parser("backup", help="online backup + integrity_check, keeps 7")
    b.add_argument("--out", default="/var/lib/pixelproof/backups")
    b.add_argument("--keep", type=_positive_int, default=KEEP_BACKUPS)
    b.set_defaults(func=cmd_backup)

    r = sub.add_parser("restore", help="check a backup file before restoring it")
    r.add_argument("file")
    r.add_argument("--check", action="store_true", help="only verify, never modify anything")
    r.set_defaults(func=cmd_restore)

    sub.add_parser("stats", help="counts and recent audit events").set_defaults(func=cmd_stats)

    k = sub.add_parser("revoke-key", help="revoke a key")
    k.add_argument("key_id")
    k.add_argument("--reason", choices=REVOKE_REASONS, required=True)
    k.set_defaults(func=cmd_revoke_key)

    u = sub.add_parser("unpublish", help="take down a record")
    u.add_argument("photo_id")
    u.add_argument("--reason", required=True)
    u.set_defaults(func=cmd_unpublish)

    t = sub.add_parser("mail-tail", help="show mock email codes (MOCK_MAIL=1 only)")
    t.add_argument("-f", "--follow", action="store_true")
    t.add_argument("-n", "--lines", type=int, default=10)
    t.set_defaults(func=cmd_mail_tail)

    sub.add_parser("purge", help="delete expired operational rows").set_defaults(func=cmd_purge)
    return p


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
