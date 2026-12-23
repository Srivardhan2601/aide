"""Notifications that reach your phone even when Aide is closed (standard web push).

They travel through your browser maker's push service (Google, Apple, Mozilla or Microsoft), encrypted so
only your device can read them. They say who a reply is for, never what the message says.
"""
from __future__ import annotations

import base64
import json
import logging
import threading
from urllib.parse import urlsplit

from .db.store import DB

log = logging.getLogger("aide.push")

# Only the browsers' own push services: a made-up address can't turn Aide into a way to call other computers.
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")
PUSH_SUFFIXES = (".push.apple.com", ".notify.windows.com", ".push.services.mozilla.com")


def allowed_endpoint(endpoint: str) -> bool:
    try:
        u = urlsplit(endpoint)
        host, port = (u.hostname or "").lower(), u.port
    except ValueError:
        return False
    return (u.scheme == "https" and port in (None, 443) and not u.username
            and (host in PUSH_HOSTS or host.endswith(PUSH_SUFFIXES)))


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


class Push:
    def __init__(self, db: DB):
        self.db = db
        self.lock = threading.RLock()

    def _keys(self) -> dict:
        with self.lock:
            keys = self.db.get_setting("push_keys")
            if not keys:
                from cryptography.hazmat.primitives import serialization as ser
                from cryptography.hazmat.primitives.asymmetric import ec
                k = ec.generate_private_key(ec.SECP256R1())
                keys = {"private": _b64(k.private_numbers().private_value.to_bytes(32, "big")),
                        "public": _b64(k.public_key().public_bytes(ser.Encoding.X962, ser.PublicFormat.UncompressedPoint))}
                self.db.set_setting("push_keys", keys)
            return keys

    def public_key(self) -> str:
        return self._keys()["public"]

    def subs(self) -> list[dict]:
        return self.db.get_setting("push_subs", []) or []

    def subscribe(self, device: str, subscription: dict) -> None:
        with self.lock:
            kept = [s for s in self.subs() if s["subscription"]["endpoint"] != subscription["endpoint"]]
            self.db.set_setting("push_subs", [*kept, {"device": device, "subscription": subscription}][-20:])

    def unsubscribe(self, *, endpoint: str | None = None, device: str | None = None) -> None:
        with self.lock:
            self.db.set_setting("push_subs", [s for s in self.subs() if s["subscription"]["endpoint"] != endpoint
                                              and s["device"] != device])

    def send(self, title: str, body: str, *, route: str = "approvals", device: str | None = None) -> int:
        """Notify every subscribed device (or one). Returns how many were accepted. Never raises."""
        from pywebpush import WebPushException, webpush
        sent = 0
        for s in self.subs():
            if device and s["device"] != device:
                continue
            sub = s["subscription"]
            try:
                webpush(sub, json.dumps({"title": title, "body": body, "route": route}),
                        vapid_private_key=self._keys()["private"],
                        vapid_claims={"sub": "mailto:aide@example.com"},  # a contact is required; yours stays private
                        ttl=6 * 3600, timeout=10)
                sent += 1
            except WebPushException as e:
                if e.response is not None and e.response.status_code in (404, 410):
                    self.unsubscribe(endpoint=sub["endpoint"])  # notifications were turned off on that device
                else:
                    log.warning("A notification wasn't accepted: %s", e.message)
            except Exception as e:  # noqa: BLE001 - offline, say: a missed notification must not stop Aide
                log.warning("Couldn't send a notification (%s).", type(e).__name__)
        return sent
