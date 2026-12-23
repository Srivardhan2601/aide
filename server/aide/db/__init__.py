"""SQLite connection and numbered migrations.

Each file in migrations/ (0001_*.sql, 0002_*.sql, ...) runs once, in order, inside a transaction.
The database's PRAGMA user_version records the last one applied, so the schema is never edited by hand.
"""
from __future__ import annotations

import re
import sqlite3
from pathlib import Path

MIGRATIONS_DIR = Path(__file__).with_name("migrations")


def migrations() -> list[tuple[int, Path]]:
    found = []
    for f in MIGRATIONS_DIR.glob("*.sql"):
        m = re.fullmatch(r"(\d{4})_[a-z0-9_]+\.sql", f.name)
        if not m:
            raise RuntimeError(f"Badly named migration: {f.name} (expected 0001_name.sql)")
        found.append((int(m.group(1)), f))
    found.sort()
    numbers = [n for n, _ in found]
    if numbers != list(range(1, len(numbers) + 1)):
        raise RuntimeError(f"Migrations must be numbered 1..N with no gaps, found {numbers}")
    return found


def migrate(conn: sqlite3.Connection) -> int:
    """Apply pending migrations. Returns the schema version afterwards."""
    current = conn.execute("PRAGMA user_version").fetchone()[0]
    all_migrations = migrations()
    if current > len(all_migrations):
        raise RuntimeError(f"Database is at version {current}, newer than this Aide ({len(all_migrations)}). Update Aide.")
    for number, path in all_migrations[current:]:
        try:
            conn.execute("BEGIN")
            for statement in _statements(path.read_text(encoding="utf-8")):
                conn.execute(statement)
            conn.execute(f"PRAGMA user_version = {number}")
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")  # a failed migration leaves the database exactly as it was
            raise
    return conn.execute("PRAGMA user_version").fetchone()[0]


def connect(path: Path | str) -> sqlite3.Connection:
    """Open the database, ready to use: rows by name, foreign keys on, migrations applied."""
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)  # first run: data/ doesn't exist yet
    conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)  # we manage transactions
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    if str(path) != ":memory:":
        conn.execute("PRAGMA journal_mode = WAL")
    migrate(conn)
    return conn


def _statements(sql: str) -> list[str]:
    """Split a migration into statements (executescript would commit mid-way and break the rollback)."""
    out, buf = [], ""
    for line in sql.splitlines(keepends=True):
        if not buf and line.strip().startswith("--"):
            continue
        buf += line
        if sqlite3.complete_statement(buf):
            out.append(buf.strip())
            buf = ""
    if buf.strip():
        raise RuntimeError("Migration ends with an incomplete statement")
    return out
