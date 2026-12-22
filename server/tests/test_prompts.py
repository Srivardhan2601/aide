"""Learning from your edits, the Activity history, and editing the profile and rules."""
import json
import shutil
import time
import pytest
from aide.config import CONFIG_DIR
from aide.core.drafter import build_system_prompt
@pytest.fixture(autouse=True)
def temp_config(tmp_path, monkeypatch):
    """Work on a copy of config/, so tests never touch your real profile and rules."""
    d = tmp_path / "config"
    shutil.copytree(CONFIG_DIR, d)
    monkeypatch.setenv("AIDE_CONFIG_DIR", str(d))
    return d
def test_real_config_untouched_by_tests():
    real = json.loads((CONFIG_DIR / "style_profile.json").read_text(encoding="utf-8"))
    assert real["form_of_address"]["value"] == "Sri Vardhan"
