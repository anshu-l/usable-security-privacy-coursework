"""SQLite connections with the pragmas from docs/PRD.md section 10."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager

# Bump together with a new file in migrations/.
SCHEMA_VERSION = 2

PRAGMAS = (
    "PRAGMA foreign_keys = ON",
    "PRAGMA journal_mode = WAL",
    "PRAGMA synchronous = FULL",
    "PRAGMA busy_timeout = 5000",
    # Without this, INSERT OR REPLACE deletes the conflicting row without firing
    # DELETE triggers, silently bypassing the append-only guards.
    "PRAGMA recursive_triggers = ON",
)


def connect(path: str) -> sqlite3.Connection:
    # Autocommit mode; multi-statement work goes through `transaction()`.
    conn = sqlite3.connect(path, isolation_level=None, check_same_thread=False, timeout=5.0)
    conn.row_factory = sqlite3.Row
    for pragma in PRAGMAS:
        conn.execute(pragma)
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """BEGIN IMMEDIATE so concurrent writers serialise instead of failing late."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def check_pragmas(conn: sqlite3.Connection) -> list[str]:
    problems = []
    if conn.execute("PRAGMA foreign_keys").fetchone()[0] != 1:
        problems.append("foreign_keys is off")
    if str(conn.execute("PRAGMA journal_mode").fetchone()[0]).lower() != "wal":
        problems.append("journal_mode is not WAL")
    if conn.execute("PRAGMA synchronous").fetchone()[0] != 2:
        problems.append("synchronous is not FULL")
    if conn.execute("PRAGMA busy_timeout").fetchone()[0] < 5000:
        problems.append("busy_timeout is below 5000")
    if conn.execute("PRAGMA recursive_triggers").fetchone()[0] != 1:
        problems.append("recursive_triggers is off")
    return problems


def schema_version(conn: sqlite3.Connection) -> int:
    return int(conn.execute("PRAGMA user_version").fetchone()[0])
