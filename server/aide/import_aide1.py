"""Bring your Aide 1 data into Aide 2: messages, replies, what Aide learned from you, tasks, study plan,
people notes, food carts and settings (profile, rules, food preferences).

    python -m aide.import_aide1                     # from ../aide-backend (the usual place)
    python -m aide.import_aide1 path\\to\\aide-backend

Aide 1's database is opened read-only and never changed, so you can always go back.
Aide 2 makes a safety copy of its own data first. Phone pairing from Aide 1 is not carried over.
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

from fastapi import HTTPException

from .api.settings import BACKUP_TABLES, BACKUP_VERSION, PRIVATE_KV, restore_data
from .config import SERVER_DIR, Settings
from .core.drafter import MockDrafter
from .services import Services

CONFIG_FILES = ("style_profile.json", "rules.json", "food_profile.json")


def read_aide1(backend_dir: Path) -> dict:
    """Aide 1's data in Aide 2's backup format (same tables, so rows copy across unchanged)."""
    db_path = backend_dir / "aide.db"
    if not db_path.is_file():
        raise FileNotFoundError(f"No Aide 1 database at {db_path}")
    conn = sqlite3.connect(f"{db_path.resolve().as_uri()}?mode=ro", uri=True)  # read-only: Aide 1 stays as it was
    conn.row_factory = sqlite3.Row
    try:
        have = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        tables = {t: [dict(r) for r in conn.execute(f"SELECT * FROM {t}")] if t in have else [] for t in BACKUP_TABLES}
    finally:
        conn.close()
    tables["kv"] = [r for r in tables["kv"] if r["key"] not in PRIVATE_KV]
    config = {}
    for name in CONFIG_FILES:
        f = backend_dir / "config" / name
        if f.is_file():
            config[name] = json.loads(f.read_text(encoding="utf-8"))
    return {"app": "aide", "version": BACKUP_VERSION, "tables": tables, "config": config}


def import_aide1(backend_dir: Path, settings: Settings, replace: bool = False) -> dict:
    data = read_aide1(backend_dir)
    s = Services(settings, drafter=MockDrafter())
    try:
        existing = s.db.conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
        if existing and not replace:
            raise RuntimeError(f"Aide 2 already has {existing} messages. Run again with --replace to overwrite "
                               "them (a safety copy is saved first).")
        return restore_data(s, data)
    finally:
        s.db.close()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Import your Aide 1 data into Aide 2.")
    ap.add_argument("aide1", nargs="?", default=str(SERVER_DIR.parent / "aide-backend"), help="Aide 1's aide-backend folder")
    ap.add_argument("--replace", action="store_true", help="overwrite data already in Aide 2")
    args = ap.parse_args(argv)
    try:
        out = import_aide1(Path(args.aide1), Settings.from_env(), replace=args.replace)
    except (FileNotFoundError, RuntimeError) as e:
        print(e)
        return 1
    except HTTPException as e:
        print(e.detail)
        return 1
    print("Imported from Aide 1:")
    for table, n in out["restored"].items():
        if n:
            print(f"  {table}: {n}")
    print(f"Safety copy of Aide 2's previous data: data/backups/{out['safetyCopy']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
