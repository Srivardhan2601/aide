"""Numbered migrations: applied once, in order, all-or-nothing."""
import sqlite3

import pytest

from aide import db

AIDE1_TABLES = {"messages", "approvals", "sent", "learned_examples", "food_orders", "deadlines", "study_subjects",
                "study_sessions", "people", "kv", "gmail_links", "daily_stats"}


def tables(conn):
    return {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def test_fresh_database_gets_every_migration(tmp_path):
    conn = db.connect(tmp_path / "a.db")
    assert conn.execute("PRAGMA user_version").fetchone()[0] == len(db.migrations())
    assert AIDE1_TABLES <= tables(conn)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(approvals)")}
    assert {"snooze_until", "auto_sent", "ai_draft"} <= cols  # Aide 1's later additions are in the base schema


def test_first_run_creates_the_data_folder(tmp_path):
    db.connect(tmp_path / "new" / "data" / "aide.db").close()
    assert (tmp_path / "new" / "data" / "aide.db").is_file()


def test_migrating_twice_changes_nothing(tmp_path):
    path = tmp_path / "a.db"
    db.connect(path).close()
    conn = db.connect(path)
    assert db.migrate(conn) == len(db.migrations())


def test_a_failing_migration_leaves_the_database_untouched(tmp_path, monkeypatch):
    mdir = tmp_path / "migrations"
    mdir.mkdir()
    (mdir / "0001_ok.sql").write_text("CREATE TABLE a (x INTEGER);\n", encoding="utf-8")
    (mdir / "0002_broken.sql").write_text("CREATE TABLE b (x INTEGER);\nTHIS IS NOT SQL;\n", encoding="utf-8")
    monkeypatch.setattr(db, "MIGRATIONS_DIR", mdir)
    conn = sqlite3.connect(":memory:", isolation_level=None)
    with pytest.raises(sqlite3.OperationalError):
        db.migrate(conn)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 1
    assert tables(conn) == {"a"}  # 0002's first statement was rolled back too


def test_newer_database_is_refused(tmp_path):
    conn = db.connect(tmp_path / "a.db")
    conn.execute("PRAGMA user_version = 999")
    with pytest.raises(RuntimeError, match="newer than this Aide"):
        db.migrate(conn)


def test_migration_names_are_checked(tmp_path, monkeypatch):
    (tmp_path / "0002_gap.sql").write_text("SELECT 1;", encoding="utf-8")
    monkeypatch.setattr(db, "MIGRATIONS_DIR", tmp_path)
    with pytest.raises(RuntimeError, match="no gaps"):
        db.migrations()


def test_your_settings_live_in_the_data_folder(tmp_path, monkeypatch):
    """Personal settings start as a copy of the shipped defaults, outside git; the defaults never change."""
    from aide import config
    monkeypatch.delenv("AIDE_CONFIG_DIR")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    shipped = (config.CONFIG_DIR / "rules.json").read_text(encoding="utf-8")
    config.save_json("rules.json", {"changed": True})
    assert (tmp_path / "data" / "config" / "style_profile.json").is_file()   # seeded from defaults
    assert config.load_json("rules.json") == {"changed": True}
    assert (config.CONFIG_DIR / "rules.json").read_text(encoding="utf-8") == shipped
