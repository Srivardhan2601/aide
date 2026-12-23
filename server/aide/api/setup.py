"""The Setup screen: what's ready, what isn't, and connecting Gmail without leaving the app.

The Claude key is only ever read from the environment, so Setup can test it but never asks for it.
"""
from __future__ import annotations

import json
import logging
import threading

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..channels import gmail
from ..config import load_profile
from ..services import Services
from .deps import LaptopOnly, Svc
from .schemas import GmailSetup, Setup, SetupStep

log = logging.getLogger("aide.setup")
router = APIRouter(prefix="/api/setup")
NO_KEY = "No Claude key yet, so drafts come from simple templates."


class ClientFileIn(BaseModel):
    file: dict


def claude_step(s: Services) -> SetupStep:
    if s.drafter.kind != "claude":
        return {"state": "todo", "detail": NO_KEY}
    return {"state": "done", "detail": f"Drafting with {s.settings.model}."}


def about_step() -> SetupStep:
    p = load_profile()
    if any(p.get(k, {}).get("confirm") for k in ("form_of_address", "availability")):
        return {"state": "todo", "detail": "Check your name and when you're usually free."}
    return {"state": "done", "detail": f"Aide calls you {p.get('form_of_address', {}).get('value', '')}."}


def gmail_step(s: Services) -> GmailSetup:
    def step(state, detail) -> GmailSetup:
        return {"state": state, "detail": detail, "lastCheck": s.gmail_checked}

    if s.gmail_signing_in:
        return step("waiting", "Finish signing in to Google in the browser window on your laptop.")
    if s.gmail_problem:
        return step("problem", s.gmail_problem)
    if s.gmail is not None:
        return step("connected", "Reading new mail and sending the replies you approve.")
    if not gmail.CREDENTIALS_FILE.exists():
        return step("needs_file", "Aide needs a sign-in file from Google first.")
    return step("needs_signin", "Your sign-in file is saved. Now sign in to Google.")


def data_step(s: Services) -> SetupStep:
    with s.db.lock:
        n, learned = s.db.conn.execute("SELECT (SELECT COUNT(*) FROM approvals), (SELECT COUNT(*) FROM learned_examples)").fetchone()
    if n or learned:
        return {"state": "done", "detail": f"Saved here: {n} {'reply' if n == 1 else 'replies'}, {learned} learned from your edits."}
    return {"state": "todo", "detail": "Nothing from Aide 1 yet. That's fine if you're starting fresh."}


def state(s: Services) -> Setup:
    return {"claude": claude_step(s), "about": about_step(), "gmail": gmail_step(s), "data": data_step(s)}


@router.get("")
def get_setup(s: Svc) -> Setup:
    return state(s)


@router.post("/claude/check")
def check_claude(s: Svc) -> SetupStep:
    """Ask Claude's API about the model: proves the key and model work, and costs nothing."""
    if s.drafter.kind != "claude":
        return {"state": "todo", "detail": NO_KEY}
    a = s.drafter.anthropic
    try:
        s.drafter.client.models.retrieve(s.settings.model, timeout=15)
    except a.AuthenticationError:
        return {"state": "problem", "detail": "Claude didn't accept your key. Create a new one and replace the old one."}
    except a.NotFoundError:
        return {"state": "problem", "detail": f"Your key works, but it can't use {s.settings.model}."}
    except a.APIConnectionError:
        return {"state": "problem", "detail": "Couldn't reach Claude. Check your internet connection."}
    except a.APIError as e:
        log.warning("Claude key check failed: %s", e)
        return {"state": "problem", "detail": "Claude is having trouble right now. Try again in a few minutes."}
    return {"state": "done", "detail": f"Your key works. Drafting with {s.settings.model}."}


@router.put("/gmail/file", dependencies=[LaptopOnly])
def put_client_file(body: ClientFileIn, s: Svc) -> Setup:
    problem = gmail.check_client_file(body.file)
    if problem:
        raise HTTPException(422, problem)
    gmail.save_private(gmail.CREDENTIALS_FILE, json.dumps(body.file))
    return state(s)


@router.post("/gmail/signin", dependencies=[LaptopOnly])
def sign_in(s: Svc) -> Setup:
    """Open Google's sign-in on this computer. Returns at once; Setup shows when it's finished."""
    if not gmail.CREDENTIALS_FILE.exists():
        raise HTTPException(409, "Add your Google sign-in file first.")

    def work():
        try:
            gmail.sign_in()
            s.connect_gmail()
        except Exception:  # noqa: BLE001 - closed the window, said no, or ran out of time
            log.exception("Gmail sign-in didn't finish.")
            s.gmail_problem = "The Google sign-in wasn't finished. Try again."
        finally:
            s.gmail_signing_in = False

    with s.poll_lock:
        if not s.gmail_signing_in:
            s.gmail_signing_in = True
            threading.Thread(target=work, daemon=True, name="gmail-signin").start()
    return state(s)


@router.post("/gmail/disconnect", dependencies=[LaptopOnly])
def disconnect(s: Svc) -> Setup:
    """Forget the Google sign-in on this computer. The sign-in file stays, so connecting again is one step."""
    gmail.TOKEN_FILE.unlink(missing_ok=True)
    s.gmail, s.gmail_problem, s.gmail_checked = None, "", None
    return state(s)
