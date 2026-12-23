import json
import os
import shutil
from pathlib import Path

import pytest

# Tests never touch your real database, config or Claude account.
os.environ.pop("ANTHROPIC_API_KEY", None)
os.environ["AIDE_DATA_DIR"] = str(Path(__file__).resolve().parent.parent / ".pytest_tmp" / "data")  # never your real data

from fastapi.testclient import TestClient  # noqa: E402

from aide.api import create_app  # noqa: E402
from aide.config import CONFIG_DIR, Settings  # noqa: E402
from aide.core.drafter import MockDrafter  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures" / "sample_messages.json"
UNDO_SECONDS = 0.6  # short window so the tests run fast; the real default is 5s


@pytest.fixture(autouse=True)
def temp_config(tmp_path, monkeypatch):
    """Work on a copy of config/, so tests never change the real profile and rules."""
    d = tmp_path / "config"
    shutil.copytree(CONFIG_DIR, d)
    monkeypatch.setenv("AIDE_CONFIG_DIR", str(d))
    return d


@pytest.fixture(autouse=True)
def no_real_tailscale(monkeypatch):
    """Tests never look at or change this computer's Tailscale."""
    monkeypatch.setattr("aide.tailscale.exe", lambda: None)


@pytest.fixture
def samples():
    return json.loads(FIXTURES.read_text(encoding="utf-8"))


@pytest.fixture
def client(tmp_path, temp_config):
    settings = Settings(db_path=tmp_path / "test.db", undo_seconds=UNDO_SECONDS, ui_dir=tmp_path / "no-ui")
    app = create_app(settings, drafter=MockDrafter())
    with TestClient(app) as c:  # runs the lifespan, so the background sender is live
        c.app_ref = app
        yield c
