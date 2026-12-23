"""Where messages come from and where approved replies go.

Every real channel (gmail.py, telegram.py) reads new messages and has
  send_reply(link, text) -> delivers one approved reply
send_reply() below is the one place replies leave Aide. Channels that aren't connected
(and pasted messages) are recorded as sent here and never leave this computer.
"""
from __future__ import annotations

import logging

from ..db.store import DB

log = logging.getLogger("aide.send")


def send_reply(db: DB, *, approval_id: int, channel: str, recipient: str, text: str, gmail=None, telegram=None) -> str:
    """Deliver an approved reply. Returns the transport used. Raises if a real send fails,
    so the caller can put the reply back in the queue instead of losing it."""
    if channel == "gmail":
        link = db.gmail_link_for_approval(approval_id)
        if link is not None:
            if gmail is None:
                raise RuntimeError("Gmail isn't connected")  # never record a real email as sent when it wasn't
            gmail_id = gmail.send_reply(link, text)
            db.record_sent(approval_id, channel, link["reply_to"], text, "gmail")
            log.info("[GMAIL] Sent approval %s to %s (gmail id %s)", approval_id, link["reply_to"], gmail_id)
            return "gmail"
    if channel == "telegram":
        link = db.telegram_link_for_approval(approval_id)
        if link is not None:
            if telegram is None or not telegram.connected:
                raise RuntimeError("Telegram isn't connected")
            sent_id = telegram.send_reply(link, text)
            db.record_sent(approval_id, channel, recipient, text, "telegram")
            log.info("[TELEGRAM] Sent approval %s (message %s)", approval_id, sent_id)
            return "telegram"
    db.record_sent(approval_id, channel, recipient, text, "mock")
    log.info("[NOT SENT: no connected channel] %s -> %s (approval %s)", channel, recipient, approval_id)
    return "mock"
