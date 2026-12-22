"""The Setup screen's checklist: each piece Aide needs, tested live, with the next step if it isn't ready.

Nothing here changes anything; it only looks. Each check is one of:
  ok      - working
  todo    - not set up yet; `steps` says how
  later   - arrives in a later phase (shown so you know it's coming, never as a failure)
"""
from __future__ import annotations

import os

from fastapi import APIRouter

from ..channels import gmail as gmail_mod
from .deps import Svc

router = APIRouter(prefix="/api")


def _check(id_: str, title: str, status: str, detail: str, steps: list[str] | None = None) -> dict:
    return {"id": id_, "title": title, "status": status, "detail": detail, "steps": steps or []}


def claude_check(s) -> dict:
    if s.drafter.kind == "claude":
        return _check("claude", "Claude key", "ok", f"Drafting with Claude ({s.settings.model}).")
    has_key = bool(os.environ.get("ANTHROPIC_API_KEY"))
    return _check("claude", "Claude key", "todo",
                  "A key is set but Claude didn't start; check the server window for the reason." if has_key
                  else "Aide is using simple built-in drafts until you add a key.",
                  ["Get a key at console.anthropic.com → API keys.",
                   "Windows: Start → \"Edit environment variables for your account\" → New → "
                   "ANTHROPIC_API_KEY, paste the key.",
                   "Close and reopen Aide."])


def gmail_check(s) -> dict:
    if s.gmail is not None:
        return _check("gmail", "Gmail", "ok", "Connected. New email is checked every "
                      f"{int(s.settings.gmail_poll_seconds)} seconds.")
    if not s.settings.gmail:
        return _check("gmail", "Gmail", "todo", "Off. Aide won't read or send email until you turn it on.",
                      ["Start Aide with start-with-gmail.cmd (or set AIDE_GMAIL=on).",
                       "The first time, a Google sign-in page opens: pick your account and allow access."])
    has_creds = gmail_mod.CREDENTIALS_FILE.is_file()
    return _check("gmail", "Gmail", "todo", "Turned on, but not signed in yet.",
                  ([] if has_creds else [f"Put the credentials.json from Google Cloud in {gmail_mod.SECRETS_DIR}."])
                  + ["Restart Aide and finish the Google sign-in in the browser."])


def data_check(s) -> dict:
    n = s.db.conn.execute("SELECT COUNT(*) FROM approvals").fetchone()[0]
    learned = len(s.db.list_learned())
    if n or learned:
        return _check("data", "Your Aide 1 data", "ok", f"{n} replies and {learned} learned examples are here.")
    return _check("data", "Your Aide 1 data", "todo", "Nothing imported yet (fine if you're starting fresh).",
                  ["From the server folder: python -m aide.import_aide1 ..\\aide-backend"])


@router.get("/setup")
def setup(s: Svc):
    checks = [
        claude_check(s),
        gmail_check(s),
        data_check(s),
        _check("calendar", "Google Calendar", "later", "Comes in phase 3: exams and classes on Home."),
        _check("telegram", "Telegram", "later", "Comes in phase 3: your chats in the same approval queue."),
        _check("phone", "Phone, anywhere", "later",
               "Comes in phase 3 with Tailscale: no certificate, no firewall or McAfee changes."),
    ]
    ready = sum(c["status"] == "ok" for c in checks)
    needed = sum(c["status"] != "later" for c in checks)
    return {"checks": checks, "ready": ready, "needed": needed}
