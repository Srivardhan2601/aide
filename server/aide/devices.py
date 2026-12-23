"""Which phones may use Aide.

The laptop running Aide always can. Every other device needs a pass, and gets one by entering a 6-digit
code shown on the laptop. Codes work once and for 10 minutes; 5 wrong ones lock pairing for 10 minutes.
Only a hash of each pass is stored, and any phone can be removed from the laptop at any time.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from datetime import timedelta

from .db.store import DB, iso, parse_iso, utcnow

COOKIE = "__Host-aide_device"  # the __Host- prefix makes browsers insist on HTTPS and this exact address
PASS_DAYS = 90
CODE_MINUTES = 10
MAX_FAILURES, LOCKOUT_SECONDS = 5, 600


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Devices:
    def __init__(self, db: DB):
        self.db = db
        self.lock = threading.RLock()
        self.failures: list[float] = []

    # ----- the phone address (set while phone access is on) -----
    def host(self) -> str | None:
        return self.db.get_setting("phone_host")

    def set_host(self, host: str | None) -> None:
        self.db.set_setting("phone_host", host)

    # ----- pairing -----
    def new_code(self) -> dict:
        code = {"pin": f"{secrets.randbelow(10**6):06d}", "expires": iso(utcnow() + timedelta(minutes=CODE_MINUTES))}
        with self.lock:
            self.db.set_setting("pair_pin", code)
        return code

    def locked_for(self) -> int:
        now = time.monotonic()
        self.failures = [t for t in self.failures if now - t < LOCKOUT_SECONDS]
        return int(LOCKOUT_SECONDS - (now - self.failures[0])) + 1 if len(self.failures) >= MAX_FAILURES else 0

    def pair(self, pin: str, name: str) -> str | None:
        """A new device pass for the right code, else None."""
        with self.lock:
            if self.locked_for():
                return None
            code = self.db.get_setting("pair_pin")
            live = isinstance(code, dict) and parse_iso(code["expires"]) > utcnow()
            if not live or not hmac.compare_digest(pin.encode(), code["pin"].encode()):
                self.failures.append(time.monotonic())
                return None
            token = secrets.token_urlsafe(32)
            self.db.set_setting("devices", [*self._all(), {
                "id": secrets.token_hex(4), "hash": _hash(token), "name": name[:60], "created": iso(utcnow())}])
            self.db.set_setting("pair_pin", None)  # each code works once
            self.failures.clear()
            return token

    # ----- paired devices -----
    def _all(self) -> list[dict]:
        oldest = utcnow() - timedelta(days=PASS_DAYS)
        return [d for d in self.db.get_setting("devices", []) or [] if parse_iso(d["created"]) > oldest]

    def list(self) -> list[dict]:
        return [{k: d[k] for k in ("id", "name", "created")} for d in self._all()]

    def find(self, token: str | None) -> str | None:
        """The id of the device this pass belongs to, or None."""
        if not token:
            return None
        h = _hash(token)
        return next((d["id"] for d in self._all() if hmac.compare_digest(d["hash"], h)), None)

    def remove(self, device_id: str) -> bool:
        with self.lock:
            kept = [d for d in self._all() if d["id"] != device_id]
            found = len(kept) != len(self._all())
            self.db.set_setting("devices", kept)
        return found


def device_name(user_agent: str) -> str:
    for key, label in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android phone"),
                       ("Windows", "Windows PC"), ("Macintosh", "Mac")):
        if key in user_agent:
            return label
    return "Phone"
