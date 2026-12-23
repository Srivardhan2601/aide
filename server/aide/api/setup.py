"""The Setup screen's checklist: each piece Aide needs, tested live, with the next step if it isn't ready.

Nothing here changes anything; it only looks. Each check is one of:
  ok      - working
  todo    - not set up yet; `steps` says how
  later   - arrives in a later phase (shown so you know it's coming, never as a failure)
"""
from __future__ import annotations

import os

from fastapi import APIRouter, Request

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


def google_checks(s) -> list[dict]:
    steps = ["Open Settings, Google on your laptop: it walks you through it."]
    out = []
    for id_, title, on, good, off in (
            ("gmail", "Gmail", s.gmail, "Connected. New email is checked every minute.", "Aide can't read or send email yet."),
            ("calendar", "Google Calendar", s.calendar, "Connected. Checked every 5 minutes.",
             "Aide doesn't know when you're busy yet.")):
        if on is None:
            out.append(_check(id_, title, "todo", f"Not connected. {off}", steps))
        elif s.google_problem:
            out.append(_check(id_, title, "todo", s.google_problem, steps))
        else:
            out.append(_check(id_, title, "ok", good))
    return out


def telegram_check(s) -> dict:
    steps = ["Open Settings, Telegram on your laptop: it walks you through it."]
    if not s.telegram.connected:
        return _check("telegram", "Telegram", "todo", "Not connected. Aide can't see any of your chats.", steps)
    if s.telegram_problem:
        return _check("telegram", "Telegram", "todo", s.telegram_problem, steps)
    n = len(s.telegram.chosen())
    if not n:
        return _check("telegram", "Telegram", "todo", "Connected, but no chats are switched on yet.", steps)
    return _check("telegram", "Telegram", "ok", f"Connected. Helping with {n} {'chat' if n == 1 else 'chats'}.")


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
        *google_checks(s),
        data_check(s),
        telegram_check(s),
        phone_check(s, request),
    ]
    ready = sum(c["status"] == "ok" for c in checks)
    needed = sum(c["status"] != "later" for c in checks)
    return {"checks": checks, "ready": ready, "needed": needed}
