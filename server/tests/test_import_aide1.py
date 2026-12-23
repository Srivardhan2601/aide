"""Importing Aide 1 data: everything comes across, Aide 1 is never changed, nothing is overwritten by accident."""
import hashlib
import json
import sqlite3

import pytest

from aide import services
from aide.config import Settings, load_profile
from aide.db import connect
from aide.import_aide1 import import_aide1, main


@pytest.fixture
def aide1(tmp_path):
    """A small Aide 1 folder: aide.db (same schema) + config files."""
    d = tmp_path / "aide-backend"
    (d / "config").mkdir(parents=True)
    conn = connect(d / "aide.db")
    conn.execute("INSERT INTO messages (channel, sender, text, received_at) VALUES ('telegram', 'Rahul', 'notes?', '2026-11-01T10:00:00.000+00:00')")
    conn.execute("""INSERT INTO approvals (message_id, channel, sender, original, draft, ai_draft, tone, bucket, reason,
                    confidence, status, created_at, updated_at)
                    VALUES (1, 'telegram', 'Rahul', 'notes?', 'sending tonight', 'sure', 'default', 'ask', 'r', 'high',
                    'sent', '2026-11-01T10:00:00.000+00:00', '2026-11-01T10:01:00.000+00:00')""")
    conn.execute("INSERT INTO people (name, notes, updated_at) VALUES ('Rahul', 'classmate, casual', '2026-11-01')")
    conn.execute("INSERT INTO kv (key, value) VALUES ('pair_pin', '\"123456\"'), ('quiet', '{\"allow\": [\"Mom\"]}')")
    conn.close()
    (d / "config" / "style_profile.json").write_text(json.dumps(
        {"name": "Sri Vardhan", "form_of_address": {"value": "Sri", "confirm": False}}), encoding="utf-8")
    return d


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def test_everything_comes_across(aide1, tmp_path, temp_config, monkeypatch):
    monkeypatch.setattr(services, "BACKUP_DIR", tmp_path / "backups")
    before = digest(aide1 / "aide.db")
    out = import_aide1(aide1, Settings(db_path=tmp_path / "aide2.db"))
    assert out["restored"]["messages"] == 1 and out["restored"]["approvals"] == 1 and out["restored"]["people"] == 1
    conn = sqlite3.connect(tmp_path / "aide2.db")
    assert conn.execute("SELECT draft, ai_draft FROM approvals").fetchone() == ("sending tonight", "sure")
    keys = {r[0] for r in conn.execute("SELECT key FROM kv")}
    assert "quiet" in keys and "pair_pin" not in keys  # pairing secrets stay behind
    assert load_profile()["form_of_address"]["value"] == "Sri"  # your About-you settings came too
    assert digest(aide1 / "aide.db") == before  # Aide 1 untouched


def test_existing_aide2_data_is_not_overwritten_by_accident(aide1, tmp_path, temp_config, monkeypatch):
    monkeypatch.setattr(services, "BACKUP_DIR", tmp_path / "backups")
    target = Settings(db_path=tmp_path / "aide2.db")
    import_aide1(aide1, target)
    with pytest.raises(RuntimeError, match="--replace"):
        import_aide1(aide1, target)
    assert import_aide1(aide1, target, replace=True)["restored"]["messages"] == 1
    assert any((tmp_path / "backups").iterdir())  # safety copy made before replacing


def test_missing_aide1_folder_is_a_clear_message(tmp_path, capsys):
    assert main([str(tmp_path / "nowhere")]) == 1
    assert "No Aide 1 database" in capsys.readouterr().out
