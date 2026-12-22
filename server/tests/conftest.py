import json
import os
import shutil
from pathlib import Path

import pytest

# Tests never touch your real database, config or Claude account.
os.environ.pop("ANTHROPIC_API_KEY", None)

from aide.config import CONFIG_DIR  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures" / "sample_messages.json"


@pytest.fixture(autouse=True)
def temp_config(tmp_path, monkeypatch):
    """Work on a copy of config/, so tests never change the real profile and rules."""
    d = tmp_path / "config"
    shutil.copytree(CONFIG_DIR, d)
    monkeypatch.setenv("AIDE_CONFIG_DIR", str(d))
    return d


@pytest.fixture
def samples():
    return json.loads(FIXTURES.read_text(encoding="utf-8"))
