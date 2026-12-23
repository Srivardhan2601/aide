"""What Aide does, independent of the web layer: take in messages, draft, queue, send, plan.

One Services object per app. Routers (aide/api/*) translate HTTP to these calls and back.
Behaviour is carried over from Aide 1 (aide-backend/app/main.py + extras.py) unchanged; its tests prove it.
"""
from __future__ import annotations

import json
import logging
import re
import threading
from datetime import date, datetime, timedelta
from pathlib import Path

from .channels import gmail as gmail_mod
from .config import BUCKET_LABELS, DATA_DIR, Settings, load_json
from .core import deadlines as deadlines_mod
from .core import food, planner
from .core.classifier import guess_group
from .core.drafter import get_drafter
from .db.store import DB, iso, parse_iso, utcnow
from .devices import Devices
from .push import Push

log = logging.getLogger("aide")

URGENT = re.compile(r"\b(urgent|asap|emergency|immediately|right now|hospital|accident|call me)\b", re.I)
GMAIL_EXPIRED = "Your Gmail sign-in has expired. Sign in again."
AUTOSEND_DEFAULTS = {"enabled": False, "daily_cap": 10}
FOOD_DEFAULTS = {"area": "", "diet": "no preference", "spice": "medium", "budget_cap": 500,
                 "preferred_app": "swiggy", "favorites": [], "avoid": [], "notes": ""}
BACKUP_DIR: Path = DATA_DIR / "backups"  # safety copies before a restore or import


def norm(s: str | None) -> str:
    return " ".join((s or "").split()).casefold()


def clean_list(items: list[str], limit: int = 200) -> list[str]:
    """Trim, collapse spaces, drop blanks and case-insensitive duplicates, keep order."""
    out, seen = [], set()
    for t in items:
        t = " ".join(t.split())[:limit]
        if t and t.casefold() not in seen:
            seen.add(t.casefold())
            out.append(t)
    return out


def is_urgent(sender: str, text: str, allow: list[str] | tuple = ()) -> bool:
    """Urgent words, or a sender on your quiet-mode allow list (e.g. 'Mom', 'Professor')."""
    s = sender.casefold()
    return bool(URGENT.search(text)) or any(a.strip() and a.strip().casefold() in s for a in allow)


def load_food_profile() -> dict:
    try:
        saved = load_json("food_profile.json")
    except FileNotFoundError:
        saved = {}
    return {**FOOD_DEFAULTS, **{k: v for k, v in saved.items() if not k.startswith("_")}}


def approval_json(r, allow: list[str] | tuple = ()) -> dict:
    return {
        "urgent": is_urgent(r["sender"], r["original"], allow),
        "id": r["id"], "messageId": r["message_id"], "channel": r["channel"], "from": r["sender"],
        "original": r["original"], "draft": r["draft"], "tone": r["tone"], "bucket": r["bucket"],
        "bucketLabel": BUCKET_LABELS[r["bucket"]], "reason": r["reason"], "confidence": r["confidence"],
        "status": r["status"], "sendAt": r["send_at"], "createdAt": r["created_at"], "updatedAt": r["updated_at"],
        "snoozeUntil": r["snooze_until"], "autoSent": bool(r["auto_sent"]),
    }


def deadline_json(r) -> dict:
    return {"id": r["id"], "title": r["title"], "kind": r["kind"],
            "kindLabel": deadlines_mod.KIND_LABEL.get(r["kind"], "Task"), "dueDate": r["due_date"],
            "dueTime": r["due_time"], "source": r["source"], "sender": r["sender"], "channel": r["channel"],
            "done": bool(r["done"])}


def food_json(o: dict, prefs: dict | None = None) -> dict:
    prefs = prefs or load_food_profile()
    return {
        "id": o["id"], "request": o["request"], "app": o["app"], "appLabel": food.APP_LABEL[o["app"]],
        "restaurant": o["restaurant"], "items": o["items"], "budget": o["budget"], "notes": o["notes"],
        "status": o["status"], "createdAt": o["created_at"], "updatedAt": o["updated_at"],
        "checks": food.checks(o, prefs),
        "canApprove": o["status"] == "planned" and food.can_approve(o, prefs),
        "handoffPrompt": food.handoff_prompt(o, prefs) if o["status"] in ("approved", "ordered") else None,
    }


class Services:
    def __init__(self, settings: Settings, drafter=None, gmail=None):
        self.settings = settings
        self.db = DB(settings.db_path)
        self.devices = Devices(self.db)
        self.push = Push(self.db)
        self.drafter = drafter or get_drafter(settings.model, settings.fallbacks)
        self.gmail = gmail
        self.gmail_problem = ""                # the last thing that went wrong, in plain words
        self.gmail_checked: str | None = None  # when the inbox was last read
        self.gmail_signing_in = False
        # Recent replies you edited become examples of your voice for future drafts.
        self.drafter.learned_source = lambda: self.db.list_learned(limit=8)
        self.poll_lock = threading.Lock()  # one inbox check at a time, so an email is never queued twice

    # ----- the approval queue ----------------------------------------------
    def quiet_allow(self) -> list[str]:
        return (self.db.get_setting("quiet", {}) or {}).get("allow", [])

    def aj(self, r) -> dict:
        return approval_json(r, self.quiet_allow())

    def ingest(self, channel: str, sender: str, text: str) -> int:
        """Store an incoming message, draft a reply and queue it. Returns the approval id."""
        db = self.db
        msg_id = db.add_message(channel, sender, text)
        history = db.conversation(channel, sender, before_message_id=msg_id)
        d = self.drafter.draft(channel=channel, sender=sender, text=text, history=history, about=self.notes_for(sender))
        # Every message lands in the approval queue unless auto-send is on and it's one of the safest.
        aid = db.add_approval(message_id=msg_id, channel=channel, sender=sender, original=text, draft=d.draft,
                              tone="default", bucket=d.bucket, reason=d.reason, confidence=d.confidence)
        log.info("New %s message from %s -> approval %s [%s]", channel, sender, aid, d.bucket)
        self.maybe_autosend(aid, d, channel, sender, text)
        if d.bucket != "never":  # don't track dates from spam
            for dl in deadlines_mod.extract(text):
                if db.add_deadline(**dl, source="message", message_id=msg_id, sender=sender, channel=channel):
                    log.info("Found a deadline in approval %s: %s on %s", aid, dl["kind"], dl["due_date"])
        return aid

    def maybe_autosend(self, aid: int, d, channel: str, sender: str, text: str) -> None:
        """Auto-send (off unless you switch it on): only the safest replies, within a daily cap.
        It still goes through the undo window (at least 60 seconds) and shows up in Activity."""
        a = self.autosend()
        if not a.get("enabled"):
            return
        if (d.bucket != "auto" or d.confidence != "high" or is_urgent(sender, text, self.quiet_allow())
                or not self.db.has_replied_to(channel, sender)):  # never to someone you haven't replied to yourself
            return
        if self.db.auto_sent_since(self.start_of_today()) >= a.get("daily_cap", 10):
            log.info("Auto-send daily cap reached; approval %s waits for you.", aid)
            return
        send_at = iso(utcnow() + timedelta(seconds=max(self.settings.undo_seconds, 60)))
        if self.db.update_approval(aid, where_status=("pending",), status="sending", send_at=send_at, auto_sent=1):
            log.info("Auto-sending approval %s to %s (undo window until %s).", aid, sender, send_at)

    def learn_from(self, r) -> None:
        """If you changed Aide's draft before it was sent, remember your version."""
        final, ai = r["draft"], r["ai_draft"] or r["draft"]
        if r["bucket"] == "never" or len(final.strip()) < 2 or norm(final) == norm(ai):
            return
        self.db.add_learned(approval_id=r["id"], channel=r["channel"], sender=r["sender"],
                            group_name=guess_group(r["sender"]), message=r["original"], ai_draft=ai, reply=final)
        log.info("Learned from your edit on approval %s.", r["id"])

    def process_due(self) -> int:
        """Send every approval whose undo window has closed. Returns how many were sent."""
        from .channels import send_reply

        n = 0
        for r in self.db.due_for_sending(utcnow()):
            if not self.db.claim_for_sending(r["id"], r["send_at"]):
                continue  # undone or re-approved in the meantime
            try:
                send_reply(self.db, approval_id=r["id"], channel=r["channel"], recipient=r["sender"], text=r["draft"],
                           gmail=self.gmail)
                self.db.bump_stat("handled")
                try:
                    self.learn_from(r)
                except Exception:  # noqa: BLE001 - learning must never block sending
                    log.exception("Couldn't record a learned example for approval %s.", r["id"])
                n += 1
            except Exception:  # noqa: BLE001 - never lose a reply silently
                log.exception("Sending approval %s failed; returning it to pending.", r["id"])
                self.db.update_approval(r["id"], status="pending", send_at=None)
        return n

    def connect_gmail(self) -> None:
        """Use the saved Google sign-in, if there is one."""
        try:
            self.gmail = gmail_mod.connect()
            self.gmail_problem = ""
        except gmail_mod.SignInExpired:
            self.gmail, self.gmail_problem = None, GMAIL_EXPIRED
            log.warning("Gmail sign-in has expired. Sign in again from Setup.")
        except Exception:  # noqa: BLE001 - e.g. no internet at start-up; Aide still has to open
            self.gmail, self.gmail_problem = None, "Couldn't reach Google. Check your internet, then try again."
            log.exception("Couldn't connect Gmail.")

    def check_gmail(self) -> int:
        """One inbox check that remembers how it went, for Setup to show."""
        if self.gmail is None:
            return 0
        try:
            n = self.poll_gmail()
        except Exception as e:  # noqa: BLE001 - a network blip shouldn't stop the app
            expired = type(e).__name__ == "RefreshError"
            self.gmail_problem = GMAIL_EXPIRED if expired else "The last Gmail check failed. Aide will try again in a minute."
            log.exception("Gmail check failed; will retry.")
            return 0
        self.gmail_problem, self.gmail_checked = "", iso(utcnow())
        return n

    def poll_gmail(self) -> int:
        """Queue new unread inbox mail. Returns how many emails were queued."""
        if self.gmail is None:
            return 0
        new = []
        with self.poll_lock:
            for e in self.gmail.fetch_new(self.db.gmail_seen):
                if self.db.gmail_seen(e.gmail_id):
                    continue
                aid = self.ingest("gmail", e.sender_name, e.text)
                self.db.add_gmail_link(self.db.get_approval(aid)["message_id"], gmail_id=e.gmail_id, thread_id=e.thread_id,
                                       reply_to=e.reply_to, subject=e.subject, rfc_message_id=e.rfc_message_id,
                                       references_hdr=e.references)
                new.append(aid)
        self.notify_new(new)
        return len(new)

    def notify_new(self, approval_ids: list[int]) -> int:
        """Tell your devices about replies that need you. Quiet mode lets only urgent ones through."""
        quiet = self.quiet_state()
        rows = [r for r in map(self.db.get_approval, approval_ids)
                if r and r["status"] == "pending" and r["bucket"] != "never"]
        urgent = [r for r in rows if is_urgent(r["sender"], r["original"], quiet["allow"])]
        show = urgent if quiet["active"] else rows
        if not show:
            return 0
        if len(show) > 1:
            return self.push.send(f"{len(show)} replies to review", ", ".join(dict.fromkeys(r["sender"] for r in show))[:120])
        r = show[0]
        return self.push.send(r["sender"], "Urgent: a reply is ready to review." if urgent else "A reply is ready to review.")

    # ----- quiet mode --------------------------------------------------------
    def quiet_state(self) -> dict:
        q = self.db.get_setting("quiet", {}) or {}
        until = q.get("until")
        active = bool(until) and parse_iso(until) > utcnow()
        allow = q.get("allow", [])
        held = 0
        if active and q.get("started"):
            held = sum(1 for r in self.db.approvals_since(q["started"])
                       if r["status"] == "pending" and not is_urgent(r["sender"], r["original"], allow))
        return {"active": active, "until": until if active else None, "started": q.get("started") if active else None,
                "allow": allow, "held": held}

    # ----- settings stored in the database ---------------------------------------
    @staticmethod
    def start_of_today() -> str:
        return iso(datetime.combine(datetime.now().date(), datetime.min.time()).astimezone())

    def autosend(self) -> dict:
        return {**AUTOSEND_DEFAULTS, **(self.db.get_setting("autosend", {}) or {})}

    def notes_for(self, sender: str) -> str:
        with self.db.lock:
            r = self.db.conn.execute("SELECT notes FROM people WHERE name = ?", (sender,)).fetchone()
        return r["notes"] if r else ""

    # ----- study plan ----------------------------------------------------------
    def study_settings(self) -> dict:
        return {"daily_minutes": 240, **(self.db.get_setting("study", {}) or {})}

    def subjects(self) -> list[dict]:
        with self.db.lock:
            rows = self.db.conn.execute("SELECT * FROM study_subjects ORDER BY exam_date, id").fetchall()
        return [{**dict(r), "topics": json.loads(r["topics"]), "exam_date": date.fromisoformat(r["exam_date"])} for r in rows]

    def replan(self) -> list[str]:
        """Rebuild every future session. Done sessions stay; missed ones are rescheduled from today."""
        db, today = self.db, datetime.now().date()
        with db.lock:
            done_rows = db.conn.execute("SELECT subject_id, topic, kind FROM study_sessions WHERE done = 1").fetchall()
            done = {(r["subject_id"], r["topic"], r["kind"]) for r in done_rows}
            sessions, warnings = planner.build_plan(self.subjects(), today, self.study_settings()["daily_minutes"], done)
            db.conn.execute("DELETE FROM study_sessions WHERE done = 0")
            db.conn.executemany(
                "INSERT INTO study_sessions (subject_id, subject, topic, kind, day, minutes) VALUES (?, ?, ?, ?, ?, ?)",
                [(s["subject_id"], s["subject"], s["topic"], s["kind"], s["day"].isoformat(), s["minutes"]) for s in sessions])
            db.conn.commit()
        db.set_setting("study_warnings", warnings)
        return warnings

    @staticmethod
    def session_json(r) -> dict:
        return {"id": r["id"], "subjectId": r["subject_id"], "subject": r["subject"], "topic": r["topic"],
                "kind": r["kind"], "day": r["day"], "minutes": r["minutes"], "done": bool(r["done"])}

    def study_today(self) -> list[dict]:
        today = datetime.now().date().isoformat()
        with self.db.lock:
            rows = self.db.conn.execute("SELECT * FROM study_sessions WHERE day = ? ORDER BY kind DESC, id", (today,)).fetchall()
        return [self.session_json(r) for r in rows]
