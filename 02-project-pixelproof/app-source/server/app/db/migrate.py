"""Migration runner: numbered .sql files tracked by PRAGMA user_version."""

from __future__ import annotations

import contextlib
import os
import re
import sqlite3
from pathlib import Path

from app.db.conn import connect, schema_version

_NAME_RE = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")


def migrations_dir() -> Path:
    override = os.environ.get("PXP_MIGRATIONS_DIR")
    if override:
        return Path(override)
    packaged = Path(__file__).resolve().parent.parent / "migrations"  # inside the wheel
    if packaged.is_dir():
        return packaged
    return Path(__file__).resolve().parent.parent.parent / "migrations"  # source tree


def discover(directory: Path | None = None) -> list[tuple[int, Path]]:
    directory = directory or migrations_dir()
    found: list[tuple[int, Path]] = []
    for p in sorted(directory.iterdir()):
        m = _NAME_RE.match(p.name)
        if m:
            found.append((int(m.group(1)), p))
    numbers = [n for n, _ in found]
    if numbers != list(range(1, len(numbers) + 1)):
        raise RuntimeError("migrations must be numbered 0001, 0002, ... without gaps")
    return found


def migrate(db_path: str, directory: Path | None = None) -> tuple[int, int]:
    """Apply pending migrations; returns (version before, version after)."""
    conn = connect(db_path)
    # Rebuilding a table that others reference (create new, copy, drop old,
    # rename) only works with enforcement off, and the pragma is ignored inside
    # a transaction. Integrity is checked explicitly before each COMMIT instead.
    conn.execute("PRAGMA foreign_keys = OFF")
    try:
        before = schema_version(conn)
        for number, path in discover(directory):
            if number <= before:
                continue
            sql = path.read_text(encoding="utf-8")
            # One transaction per file, including the version bump.
            script = f"BEGIN IMMEDIATE;\n{sql}\nPRAGMA user_version = {int(number)};"
            try:
                conn.executescript(script)
                if conn.execute("PRAGMA foreign_key_check").fetchone() is not None:
                    raise sqlite3.IntegrityError(f"{path.name}: foreign key check failed")
                conn.execute("COMMIT")
            except Exception:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
        after = schema_version(conn)
    finally:
        conn.close()
    if db_path != ":memory:":
        with contextlib.suppress(OSError):
            os.chmod(db_path, 0o600)
    return before, after
