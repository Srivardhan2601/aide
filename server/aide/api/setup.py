"""The Setup screen's checklist: each piece Aide needs, tested live, with the next step if it isn't ready.

Nothing here changes anything; it only looks. Each check is one of:
  ok      - working
  todo    - not set up yet; `steps` says how
  later   - arrives in a later phase (shown so you know it's coming, never as a failure)
"""
from __future__ import annotations

import os

from fastapi import APIRouter, Request

from ..channels import gmail as gmail_mod
from .deps import Svc
from .phone import phone_json

router = APIRouter(prefix="/api")
RESTART = 'Restart Aide: "Stop Aide", then "Aide", in the Start menu.'


def _check(id_: str, title: str, status: str, detail: str, steps: list[str] | None = None) -> dict:
    return {"id": id_, "title": title, "status": status, "detail": detail, "steps": steps or []}


def claude_check(s) -> dict:
    if s.drafter.kind == "claude":
        return _check("claude", "Claude key", "ok", f"Drafting with Claude ({s.settings.model}).")
    has_key = bool(os.environ.get("ANTHROPIC_API_KEY"))
    return _check("claude", "Claude key", "todo",
                  "A key is set but Claude didn't start; the reason is in server\\data\\logs\\aide.log." if has_key
                  else "Aide is using simple built-in drafts until you add a key.",
                  ["Get a key at console.anthropic.com → API keys.",
                   "Windows: Start → \"Edit environment variables for your account\" → New → "
                   "ANTHROPIC_API_KEY, paste the key.",
                   RESTART])


def gmail_check(s) -> dict:
    if s.gmail is not None:
        return _check("gmail", "Gmail", "ok", "Connected. New email is checked every "
                      f"{int(s.settings.gmail_poll_seconds)} seconds.")
    signed_in = gmail_mod.TOKEN_FILE.is_file()
    steps = [] if gmail_mod.CREDENTIALS_FILE.is_file() else [
        "Get credentials.json from Google Cloud (step by step: aide-backend\\GMAIL_SETUP.md) and save it in "
        f"{gmail_mod.SECRETS_DIR}."]
    steps += ["Open a terminal in the server folder and run: .venv\\Scripts\\python -m aide.gmail_signin", RESTART]
    return _check("gmail", "Gmail", "todo",
                  "Signed in before, but not connected now: the sign-in may have expired, or you were offline "
                  "when Aide started." if signed_in else "Not signed in. Aide can't read or send email yet.", steps)


def data_check(s) -> dict:
    n = s.db.conn.execute("SELECT COUNT(*) FROM approvals").fetchone()[0]
    learned = len(s.db.list_learned())
    if n or learned:
        return _check("data", "Your Aide 1 data", "ok", f"{n} replies and {learned} learned examples are here.")
    return _check("data", "Your Aide 1 data", "todo", "Nothing imported yet (fine if you're starting fresh).",
                  ["Open a terminal in the server folder and run: .venv\\Scripts\\python -m aide.import_aide1"])


def phone_check(s, request: Request) -> dict:
    if request.state.remote:
        return _check("phone", "Phone, anywhere", "ok", "You're using it now.")
    p = phone_json(s)
    if p["state"] == "on" and p["devices"]:
        n = len(p["devices"])
        return _check("phone", "Phone, anywhere", "ok", f"On, with {n} paired {'phone' if n == 1 else 'phones'}.")
    steps = {"missing": ["Install Tailscale on this laptop (tailscale.com/download) and sign in."],
             "signed_out": ["Open Tailscale on this laptop and sign in."]}.get(p["state"], [])
    return _check("phone", "Phone, anywhere", "todo",
                  "On, but no phone is paired yet." if p["state"] == "on" else p["detail"],
                  [*steps, "Then open Settings, Phone here: it walks you through the rest."])


@router.get("/setup")
def setup(s: Svc, request: Request):
    checks = [
        claude_check(s),
        gmail_check(s),
        data_check(s),
        _check("calendar", "Google Calendar", "later", "Comes in phase 4: exams and classes on Home."),
        _check("telegram", "Telegram", "later", "Comes in phase 5: your chats in the same approval queue."),
        phone_check(s, request),
    ]
    ready = sum(c["status"] == "ok" for c in checks)
    needed = sum(c["status"] != "later" for c in checks)
    return {"checks": checks, "ready": ready, "needed": needed}
