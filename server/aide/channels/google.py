"""One Google sign-in for Gmail and Calendar, done from inside Aide (Settings, Google).

Aide asks for the least it can use:
  gmail.readonly, gmail.send   read your inbox, send the replies you approve
  calendar.events.owned        see events on calendars you own, add the ones you approve
You can untick either one on Google's page; Aide then works with the other.
"""
from __future__ import annotations

import json
import logging
import os
import threading

from ..config import DATA_DIR

log = logging.getLogger("aide.google")

GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"]
CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.events.owned"]
SCOPES = GMAIL_SCOPES + CALENDAR_SCOPES
SECRETS_DIR = DATA_DIR / "secrets"                   # never in git, never in backups
CREDENTIALS_FILE = SECRETS_DIR / "credentials.json"  # your own Google Cloud app
TOKEN_FILE = SECRETS_DIR / "token.json"              # your sign-in
SIGN_IN_SECONDS = 300
EXPIRED = "Your Google sign-in has run out. Connect again to get email and calendar back."


def _write_private(path, text: str) -> None:
    SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text, encoding="utf-8")
    if os.name != "nt":
        tmp.chmod(0o600)
    os.replace(tmp, path)


def save_client(data: dict) -> None:
    """Keep the file downloaded from Google Cloud. Only the id and secret are used; the addresses are
    always Google's own, so a doctored file can't send your sign-in elsewhere."""
    if isinstance(data, dict) and "web" in data:
        raise ValueError("That file is for a web app. In Google Cloud, create a client of type Desktop app.")
    c = data.get("installed") if isinstance(data, dict) else None
    ok = isinstance(c, dict) and all(isinstance(c.get(k), str) and c[k] for k in ("client_id", "client_secret"))
    if not ok or not c["client_id"].endswith(".apps.googleusercontent.com"):
        raise ValueError("That isn't the file from Google Cloud. Download the JSON for your Desktop app client.")
    _write_private(CREDENTIALS_FILE, json.dumps({"installed": {
        "client_id": c["client_id"], "client_secret": c["client_secret"], "redirect_uris": ["http://localhost"],
        "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token"}}))


def load():
    """Your saved sign-in, or None. Doesn't go online: Google is contacted when first needed, so starting
    the laptop without internet doesn't leave Gmail and Calendar off."""
    if not TOKEN_FILE.is_file():
        return None
    try:
        from google.oauth2.credentials import Credentials
        creds = Credentials.from_authorized_user_file(str(TOKEN_FILE))  # with the permissions you gave then
        return creds if creds.refresh_token else None
    except Exception as e:  # noqa: BLE001 - a damaged file: Aide still starts
        log.error("Couldn't read the Google sign-in (%s). Connect again in Settings, Google.", type(e).__name__)
        return None


def allows(creds, scopes: list[str]) -> bool:
    return set(scopes) <= set(creds.scopes or [])


def forget() -> None:
    TOKEN_FILE.unlink(missing_ok=True)


def sign_in():
    """Open Google's page in this laptop's browser and wait for the answer. Returns the new sign-in."""
    from google_auth_oauthlib.flow import InstalledAppFlow

    os.environ["OAUTHLIB_RELAX_TOKEN_SCOPE"] = "1"  # unticking a box on Google's page is allowed, not an error
    flow = InstalledAppFlow.from_client_secrets_file(str(CREDENTIALS_FILE), SCOPES)
    creds = flow.run_local_server(port=0, prompt="consent", timeout_seconds=SIGN_IN_SECONDS,
                                  authorization_prompt_message=None,
                                  success_message="Done. You can close this tab and go back to Aide.")
    granted = creds.granted_scopes or creds.scopes
    data = {**json.loads(creds.to_json()), "scopes": granted.split() if isinstance(granted, str) else list(granted)}
    _write_private(TOKEN_FILE, json.dumps(data))
    return load()


def explain(e: Exception) -> str | None:
    """A Google error in plain words, or None if it's just the network (it'll be tried again)."""
    name = type(e).__name__
    if name == "RefreshError":
        return EXPIRED
    if name == "HttpError":
        text, status = str(e), getattr(getattr(e, "resp", None), "status", None)
        if "accessNotConfigured" in text or "has not been used in project" in text:
            api = "Google Calendar API" if "calendar" in text.lower() else "Gmail API"
            return f"The {api} is off in your Google Cloud project. Turn it on there, wait a minute, and check again."
        if str(status) in ("401", "403"):
            return "Google refused the request. Connect again, and leave both boxes ticked."
    return None


class SignIn:
    """The Connect button: one sign-in at a time, in the background. A newer click replaces an older one."""

    def __init__(self, on_done):
        self.on_done, self.lock, self.turn = on_done, threading.Lock(), 0
        self.waiting, self.problem = False, None

    def start(self) -> threading.Thread:
        with self.lock:
            self.turn += 1
            self.waiting, self.problem = True, None
            t = threading.Thread(target=self._run, args=(self.turn,), daemon=True)
        t.start()
        return t

    def _run(self, turn: int) -> None:
        problem = None
        try:
            creds = sign_in()
            if creds is None:
                problem = "Google didn't return a lasting sign-in. Please try again."
            elif not (allows(creds, GMAIL_SCOPES) or allows(creds, CALENDAR_SCOPES)):
                problem = "No permissions were ticked on Google's page. Connect again and tick the boxes."
            else:
                self.on_done(creds)
        except Exception as e:  # noqa: BLE001 - shown on the screen instead
            log.warning("Google sign-in didn't finish (%s).", type(e).__name__)
            problem = {"AccessDeniedError": "You cancelled on Google's page. Nothing was connected.",
                       "WSGITimeoutError": "Google's page wasn't finished in time. Please try again."}.get(
                           type(e).__name__, "The sign-in didn't finish. Check your internet and the file, then try again.")
        with self.lock:
            if turn == self.turn:
                self.waiting, self.problem = False, problem
