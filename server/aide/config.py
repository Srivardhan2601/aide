"""Settings and the style profile / rules files."""
from __future__ import annotations

import json
import os
import shutil
import threading
from dataclasses import dataclass, field
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
CONFIG_DIR = SERVER_DIR / "config"                   # defaults shipped with Aide (in git)
DATA_DIR = Path(os.environ.get("AIDE_DATA_DIR", SERVER_DIR / "data"))  # everything personal (git-ignored)
DEFAULT_UI_DIR = SERVER_DIR.parent / "web" / "dist"  # the built React app
DEFAULT_DB = DATA_DIR / "aide.db"

DEFAULT_MODEL = "claude-opus-5-6"  # set AIDE_MODEL=claude-sonnet-5-5 for roughly half the cost

# Channel names a message can come from (pasted messages can name any of them; phase 2 decides the final list).
CHANNELS = ("gmail", "outlook", "whatsapp", "instagram", "x", "telegram", "slack", "linkedin", "calendar")

BUCKET_LABELS = {"auto": "Auto-handle", "ask": "Ask first", "never": "Never"}
BUCKET_RANK = {"auto": 0, "ask": 1, "never": 2}
MINUTES_PER_REPLY = 3


@dataclass
class Settings:
    db_path: Path = DEFAULT_DB
    ui_dir: Path = DEFAULT_UI_DIR
    undo_seconds: float = 5.0
    model: str = DEFAULT_MODEL
    # Server-side refusal fallbacks ("default" or "off"). See drafter.py.
    fallbacks: str = "default"
    # Use the saved Google sign-in (Settings, Google). Off here so tests never touch a real account.
    google: bool = False
    telegram: bool = False  # likewise the saved Telegram sign-in
    gmail: bool = True  # AIDE_GMAIL=off keeps Gmail off even when signed in
    gmail_poll_seconds: float = 60.0
    port: int = 8000
    cors_origins: list[str] = field(default_factory=lambda: [
        "http://localhost:8000", "http://127.0.0.1:8000",
        "http://localhost:5173", "http://127.0.0.1:5173",
    ])

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            db_path=Path(os.environ.get("AIDE_DB", DEFAULT_DB)),
            ui_dir=Path(os.environ.get("AIDE_UI_DIR", DEFAULT_UI_DIR)),
            undo_seconds=float(os.environ.get("AIDE_UNDO_SECONDS", "5")),
            model=os.environ.get("AIDE_MODEL", DEFAULT_MODEL),
            fallbacks=os.environ.get("AIDE_FALLBACKS", "default"),
            google=True,
            telegram=True,
            gmail=os.environ.get("AIDE_GMAIL", "on").lower() in ("on", "1", "true", "yes"),
            gmail_poll_seconds=float(os.environ.get("AIDE_GMAIL_POLL_SECONDS", "60")),
            port=int(os.environ.get("AIDE_PORT", "8000")),
        )


_first_use = threading.Lock()


def config_dir() -> Path:
    """Your profile, rules and food preferences: data/config, started from the shipped defaults on first use.
    (AIDE_CONFIG_DIR overrides, e.g. in tests.)"""
    override = os.environ.get("AIDE_CONFIG_DIR")
    if override:
        return Path(override)
    mine = DATA_DIR / "config"
    with _first_use:  # two requests at once on a new install must not both create it
        if not mine.is_dir():
            half = mine.with_name("config.new")  # finished, then renamed: never a half-copied folder
            shutil.copytree(CONFIG_DIR, half, dirs_exist_ok=True)
            half.rename(mine)
    return mine


def load_json(name: str) -> dict:
    with open(config_dir() / name, encoding="utf-8") as f:
        return json.load(f)


def save_json(name: str, data: dict) -> None:
    """Write atomically: a crash mid-write can't leave a half-written config file."""
    path = config_dir() / name
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def load_profile() -> dict:
    """Read fresh on every draft so edits to the file apply without a restart."""
    return load_json("style_profile.json")


def load_rules() -> dict:
    return load_json("rules.json")
