"""What Aide does, independent of the web layer: take in messages, draft, queue, send, plan.

One Services object per app. Routers (aide/api/*) translate HTTP to these calls and back.
Behaviour is carried over from Aide 1 (aide-backend/app/main.py + extras.py) unchanged; its tests prove it.
"""
from __future__ import annotations

import json
import logging
import re
import threading
from datetime import date, datetime, time, timedelta
from pathlib import Path

from .config import BUCKET_LABELS, DATA_DIR, Settings, load_json
from .core import deadlines as deadlines_mod
from .channels import google
from .channels import telegram as tg
from .channels.calendar import DAYS_AHEAD, Calendar
from .channels.gmail import Gmail
from .core import availability, food, planner
from .core.classifier import classify, guess_group
from .core.drafter import get_drafter
from .db.store import DB, iso, parse_iso, utcnow
from .devices import Devices
from .push import Push
from .study import StudyHelp

log = logging.getLogger("aide")

URGENT = re.compile(r"\b(urgent|asap|emergency|immediately|right now|hospital|accident|call me)\b", re.I)
EXAM = re.compile(r"\b(exam|viva|quiz|midterm|mid-?sem|end-?sem|finals?|practicals?)s?\b", re.I)
AUTOSEND_DEFAULTS = {"enabled": False, "daily_cap": 10}
FOOD_DEFAULTS = {"area": "", "diet": "no preference", "spice": "medium", "budget_cap": 500,
                 "preferred_app": "swiggy", "favorites": [], "avoid": [], "notes": ""}
HOURS_DEFAULTS = {"start": "09:00", "end": "21:00"}  # when others may ask for your time, and you study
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
            "done": bool(r["done"]), "onCalendar": bool(r["on_calendar"])}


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
    def __init__(self, settings: Settings, drafter=None, gmail=None, calendar=None):
        self.settings = settings
        self.db = DB(settings.db_path)
        self.devices = Devices(self.db)
        self.push = Push(self.db)
        self.drafter = drafter or get_drafter(settings.model, settings.fallbacks)
        self.gmail = gmail
        self.calendar = calendar
        self.calendar_lock = threading.Lock()  # one "add to calendar" at a time
        self.study = StudyHelp(self)
        self.telegram = tg.Telegram(self.db)
        self.google = google.SignIn(self.connect_google)
        self.telegram_problem: str | None = None
        self.telegram_lock = threading.Lock()  # one check at a time, so a message is never queued twice
        self.google_problem: str | None = None  # what's wrong with the connection, in plain words
        # Recent replies you edited become examples of your voice for future drafts.
        self.drafter.learned_source = lambda: self.db.list_learned(limit=8)
        self.poll_lock = threading.Lock()  # one inbox check at a time, so an email is never queued twice

    # ----- the approval queue ----------------------------------------------
    def quiet_allow(self) -> list[str]:
        return (self.db.get_setting("quiet", {}) or {}).get("allow", [])

    def aj(self, r) -> dict:
        # delivers: approving really sends it. Otherwise (a pasted message) you send it yourself.
        return {**approval_json(r, self.quiet_allow()), "delivers": (self.db.gmail_link_for_approval(r["id"])
                                                                      or self.db.telegram_link_for_approval(r["id"])) is not None}

    def draft(self, *, sender: str, text: str, **kw):
        """Every draft goes through here. If they're asking for your time, it uses your calendar, and then
        always waits for you: when you're free is yours to share."""
        a = None
        busy = self.calendar.busy() if self.calendar else None
        if busy is not None and classify(text, sender).bucket != "never":
            a = availability.for_message(text, busy, *self.free_hours(), datetime.now())
        if a is None:
            return self.drafter.draft(sender=sender, text=text, **kw)
        d = self.drafter.draft(sender=sender, text=text, availability=a, **kw)
        if d.bucket == "never":
            return d
        d.bucket = "ask"
        d.confidence = "low" if a.clash or d.confidence == "low" else "medium"
        wrong = availability.times_outside(d.draft, a)
        d.reason = (f"You're busy {availability.day_name(a.asked.date())} at {availability.clock(a.asked)}." if a.clash
                    else f"Check the time: {wrong[0]} isn't one of your free times." if wrong
                    else "Asks for your time. Checked against your calendar.")
        return d

    def ingest(self, channel: str, sender: str, text: str, history: list[dict] | None = None) -> int:
        """Store an incoming message, draft a reply and queue it. Returns the approval id."""
        db = self.db
        msg_id = db.add_message(channel, sender, text)
        history = history or db.conversation(channel, sender, before_message_id=msg_id)
        d = self.draft(channel=channel, sender=sender, text=text, history=history, about=self.notes_for(sender))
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
                           gmail=self.gmail, telegram=self.telegram)
                self.db.bump_stat("handled")
                try:
                    self.learn_from(r)
                except Exception:  # noqa: BLE001 - learning must never block sending
                    log.exception("Couldn't record a learned example for approval %s.", r["id"])
                n += 1
            except Exception as e:  # noqa: BLE001 - never lose a reply silently
                log.exception("Sending approval %s failed; returning it to pending.", r["id"])
                self.db.update_approval(r["id"], status="pending", send_at=None, reason="Not sent. " + (
                    (tg if r["channel"] == "telegram" else google).explain(e)
                    or (str(e) + "." if isinstance(e, RuntimeError) else "The connection dropped. Approve again to retry.")))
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

    def check_telegram(self) -> int:
        """One round: queue new Telegram messages, and withdraw drafts you no longer need. Never raises."""
        if not self.telegram.connected:
            return 0
        new = []
        try:
            with self.telegram_lock:
                bursts, answered = self.telegram.fetch()
                for chat_id, my_id in answered.items():
                    for r in self.db.telegram_pending(chat_id):
                        if r["last_id"] < my_id:
                            self.db.update_approval(r["id"], where_status=("pending",), status="rejected",
                                                    reason="You answered in Telegram.")
                for b in bursts:
                    if not self.db.telegram_seen(b.chat_id, b.last_id):
                        new.append(self._queue_burst(b))
                    self.telegram.done(b)
            self.telegram_problem = None
        except Exception as e:  # noqa: BLE001 - offline or signed out: try again next time
            self.telegram_problem = tg.explain(e)
            log.warning("Telegram check didn't work (%s); will retry.", type(e).__name__)
        self.notify_new(new)
        return len(new)

    def _queue_burst(self, b) -> int:
        """If they wrote again before you got to the last draft, one new draft answers everything."""
        waiting = self.db.telegram_pending(b.chat_id)
        text = "\n".join([*(r["original"] for r in waiting), b.text])[-tg.MAX_TEXT:]
        aid = self.ingest("telegram", b.name, text, history=b.history)
        self.db.add_telegram_link(self.db.get_approval(aid)["message_id"], chat_id=b.chat_id, access_hash=b.access_hash,
                                  last_id=b.last_id)
        for r in waiting:
            self.db.update_approval(r["id"], where_status=("pending",), status="rejected",
                                    reason="They wrote again, so there's a newer draft.")
        return aid

    def problems(self) -> list[dict]:
        """Connections that need you, for Home."""
        return [{"title": f"{name} needs you", "text": text, "where": name}
                for name, text in (("Google", self.google_problem), ("Telegram", self.telegram_problem)) if text]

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

    def check_reminders(self, headline, now: datetime | None = None) -> int:
        """The morning summary (once, 8 AM to noon) and timed tasks an hour before. Each goes out once.
        In quiet mode only exams get through."""
        if not self.push.subs():
            return 0
        now = now or datetime.now()
        quiet, today, sent = self.quiet_state()["active"], now.date().isoformat(), 0
        done = self.db.get_setting("reminded", {}) or {}
        if done.get("day") != today:
            done = {"day": today, "tasks": done.get("tasks", [])[-100:]}
        if 8 <= now.hour < 12 and not quiet and not done.get("morning"):
            done["morning"] = True
            sent += self.push.send("Good morning", headline(), route="home")
        for d in self.db.list_deadlines():
            if not d["due_time"] or (quiet and d["kind"] != "exam"):
                continue
            at = datetime.combine(date.fromisoformat(d["due_date"]), time.fromisoformat(d["due_time"]))
            key = f"{d['id']} {at.isoformat()}"  # a changed time reminds again
            if timedelta(0) < at - now <= timedelta(hours=1) and key not in done["tasks"]:
                done["tasks"].append(key)
                sent += self.push.send(d["title"], f"At {availability.clock(at)}.", route="tasks")
        self.db.set_setting("reminded", done)
        return sent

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

    # ----- Google --------------------------------------------------------------
    def connect_google(self, creds) -> None:
        """Start using a Google sign-in. Goes online only when something is first needed."""
        from googleapiclient.discovery import build
        self.gmail = (Gmail(build("gmail", "v1", credentials=creds, cache_discovery=False))
                      if self.settings.gmail and google.allows(creds, google.GMAIL_SCOPES) else None)
        self.calendar = (Calendar(build("calendar", "v3", credentials=creds, cache_discovery=False))
                         if google.allows(creds, google.CALENDAR_SCOPES) else None)
        self.google_problem = None

    def disconnect_google(self) -> None:
        self.gmail = self.calendar = self.google_problem = None
        self.google.problem = None
        self.replan_if_calendar_changed()

    def check_google(self, force: bool = False) -> None:
        """One round of background checks: new email, and the calendar every 5 minutes (or now)."""
        problem = None
        for name, work in (("Gmail", self.poll_gmail), ("Calendar", lambda: self.refresh_calendar(force))):
            try:
                work()
            except Exception as e:  # noqa: BLE001 - offline or signed out: try again next time
                problem = google.explain(e) or problem
                log.warning("%s check didn't work (%s); will retry.", name, type(e).__name__)
        self.google_problem = problem

    def refresh_calendar(self, force: bool = False) -> None:
        if self.calendar and (force or self.calendar.age() > 300):
            self.calendar.refresh()
            self.replan_if_calendar_changed()

    # ----- when you're free ------------------------------------------------------
    def free_hours(self) -> tuple[time, time]:
        h = {**HOURS_DEFAULTS, **(self.db.get_setting("calendar_hours", {}) or {})}
        return time.fromisoformat(h["start"]), time.fromisoformat(h["end"])

    def free_by_day(self) -> dict[date, int] | None:
        """Free minutes on each coming day, or None without an up-to-date calendar."""
        busy = self.calendar.busy() if self.calendar else None
        if busy is None:
            return None
        today = datetime.now().date()
        return {d: availability.free_minutes(d, busy, *self.free_hours())
                for d in (today + timedelta(days=i) for i in range(DAYS_AHEAD))}

    def replan_if_calendar_changed(self) -> None:
        """Re-plan study around your calendar, but only when it matters to the plan."""
        if self.calendar and self.calendar.busy() is None:
            return  # couldn't check: keep the last plan
        free = self.free_by_day()
        now = {d.isoformat(): m for d, m in free.items()} if free is not None else None
        if now != self.db.get_setting("calendar_free") and self.subjects():
            self.replan()
        self.db.set_setting("calendar_free", now)

    def calendar_today(self) -> list[dict]:
        """What's left on your calendar today and tomorrow."""
        if not self.calendar or self.calendar.busy() is None:
            return []
        now = datetime.now()
        end = datetime.combine(now.date() + timedelta(days=2), time.min)
        return [{"title": e["title"], "allDay": e["allDay"], "start": e["start"].isoformat(timespec="minutes"),
                 "end": e["end"].isoformat(timespec="minutes")}
                for e in self.calendar.events if e["end"] > now and e["start"] < end]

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
            done_rows = db.conn.execute("SELECT subject_id, topic, kind, day FROM study_sessions WHERE done = 1").fetchall()
            done = {(r["subject_id"], r["topic"], r["kind"]) for r in done_rows}
            sessions, warnings = planner.build_plan(self.subjects(), today, self.study_settings()["daily_minutes"], done,
                                                    self.free_by_day(), self.study.weak(), self.study.reviews(done_rows))
            db.conn.execute("DELETE FROM study_sessions WHERE done = 0")
            db.conn.executemany(
                "INSERT INTO study_sessions (subject_id, subject, topic, kind, day, minutes) VALUES (?, ?, ?, ?, ?, ?)",
                [(s["subject_id"], s["subject"], s["topic"], s["kind"], s["day"].isoformat(), s["minutes"]) for s in sessions])
            db.conn.commit()
        db.set_setting("study_warnings", warnings)
        return warnings

    def exams(self) -> list[dict]:
        """Upcoming exams from Tasks, the study plan and your calendar, one entry per exam, soonest first."""
        today, out = datetime.now().date(), []

        def add(title: str, day: date, at: str | None) -> None:
            words = set(norm(title).split()) - {"exam", "test", "final", "the"}
            if day >= today and not any(day == e["day"] and (words & e["words"] or not words) for e in out):
                out.append({"title": title, "day": day, "time": at, "words": words})
        for d in self.db.list_deadlines():
            if d["kind"] == "exam":
                add(d["title"], date.fromisoformat(d["due_date"]), d["due_time"])
        for x in self.subjects():
            add(f"{x['name']} exam", x["exam_date"], None)
        if self.calendar and self.calendar.busy() is not None:
            for e in self.calendar.events:
                if EXAM.search(e["title"]):
                    add(e["title"], e["start"].date(), None if e["allDay"] else e["start"].strftime("%H:%M"))
        return sorted(({k: e[k] for k in ("title", "day", "time")} for e in out), key=lambda e: (e["day"], e["time"] or "99:99"))

    @staticmethod
    def session_json(r) -> dict:
        return {"id": r["id"], "subjectId": r["subject_id"], "subject": r["subject"], "topic": r["topic"],
                "kind": r["kind"], "day": r["day"], "minutes": r["minutes"], "done": bool(r["done"])}

    def study_today(self) -> list[dict]:
        today = datetime.now().date().isoformat()
        with self.db.lock:
            rows = self.db.conn.execute("SELECT * FROM study_sessions WHERE day = ? ORDER BY kind DESC, id", (today,)).fetchall()
        sessions = [{**self.session_json(r), "at": None} for r in rows]
        busy = self.calendar.busy() if self.calendar else None
        if busy is not None:  # suggest a time for what's left, around your calendar
            now = datetime.now()
            left = [x for x in sessions if not x["done"]]
            free = availability.gaps(now.date(), busy, *self.free_hours(), now)
            for x, at in zip(left, availability.place([x["minutes"] for x in left], free)):
                x["at"] = at.strftime("%H:%M") if at else None
        return sessions
