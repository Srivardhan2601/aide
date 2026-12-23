"""Talk to Aide: short spoken questions answered from your own data, and commands while it reads you replies.
Understanding the words is in aide/core/voice.py; this file builds the answers. Food is never ordered by voice."""
from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import voice
from ..services import Services, deadline_json
from .deps import Svc
from .tasks import build_brief, capture_text

router = APIRouter(prefix="/api/voice")

CHANNEL_NAMES = {"gmail": "Gmail", "outlook": "Outlook", "whatsapp": "WhatsApp", "instagram": "Instagram",
                 "x": "X", "telegram": "Telegram", "slack": "Slack", "linkedin": "LinkedIn", "calendar": "Calendar"}
STOPWORDS = {"when", "is", "my", "the", "next", "exam", "exams", "test", "what", "whats", "what's", "about",
             "for", "a", "an", "do", "i", "have", "and", "on", "of", "upcoming", "date", "day", "time"}


class VoiceIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


def spoken_due(d: dict, today: date) -> str:
    return voice.when_words(date.fromisoformat(d["dueDate"]), today) + voice.time_words(d["dueTime"])


def upcoming_exams(s: Services, today: date) -> list[dict]:
    """Exams from Tasks and from the study plan (one entry per exam)."""
    out = [{"title": d["title"], "day": date.fromisoformat(d["dueDate"]), "time": d["dueTime"]}
           for d in map(deadline_json, s.db.list_deadlines()) if d["kind"] == "exam" and d["dueDate"] >= today.isoformat()]
    seen = {(e["day"], voice.norm(e["title"])) for e in out}
    for x in s.subjects():
        if x["exam_date"] >= today and not any(day == x["exam_date"] and voice.norm(x["name"]) in t for day, t in seen):
            out.append({"title": f"{x['name']} exam", "day": x["exam_date"], "time": None})
    return sorted(out, key=lambda e: (e["day"], e["time"] or "99:99"))


def talk_answer(s: Services, text: str) -> dict:  # noqa: C901 - one branch per intent, kept flat on purpose
    intent = voice.talk_intent(text)
    today = datetime.now().date()
    out = lambda say, **kw: {"intent": intent, "say": say, **kw}  # noqa: E731

    if intent == "stop":
        return out("Okay. I'm here when you need me.", end=True)
    if intent == "help":
        return out(voice.HELP)
    if intent == "replies":
        n = len(s.db.list_approvals("pending"))
        if not n:
            return out("No replies are waiting. You're all caught up.")
        return out(f"Okay, let's go through your {n} {'reply' if n == 1 else 'replies'}.", action="replies")
    if intent == "food":
        res = capture_text(s, text[:1000])
        if res["kind"] != "food":
            return out("I couldn't tell what to order. Try: order 2 masala dosa from MTR.")
        o = res["order"]
        items = voice.join_words([f"{i['qty']} {i['name']}" for i in o["items"]])
        frm = f" from {o['restaurant']}" if o["restaurant"] else ""
        return out(f"I've planned a {o['appLabel']} cart: {items}{frm}. Check it in Food and approve it there. "
                   "I never place orders by voice.", view="food")
    if intent == "add":
        rem = voice.parse_reminder(text)
        if not rem:
            return out("When is it due? Say it again with a day, like: remind me to submit the lab record on Friday.")
        dup = any(r["title"].lower() == rem["title"].lower() and r["due_date"] == rem["due_date"]
                  for r in s.db.list_deadlines())
        did = None if dup else s.db.add_deadline(**rem, source="manual")
        when = spoken_due({"dueDate": rem["due_date"], "dueTime": rem["due_time"]}, today)
        if not did:
            return out(f"{rem['title']} is already on your list.", view="tasks")
        return out(f"Added: {rem['title']}, {when}.", view="tasks")
    if intent == "study":
        if not s.subjects():
            return out("You don't have a study plan yet. Open Study, add your exams and topics, and I'll plan your days.",
                       view="study")
        sessions = s.study_today()
        left = [x for x in sessions if not x["done"]]
        if not sessions:
            return out("Nothing is planned for today. Enjoy the break, or replan in Study.", view="study")
        if not left:
            return out("You've finished today's study plan. Nice work!", view="study")
        total = voice.minutes_words(sum(x["minutes"] for x in left))
        parts = [f"{x['subject']}, {x['topic']}" if x["topic"] != "Full revision" else f"full revision of {x['subject']}"
                 for x in left[:4]]
        if len(left) == 1:
            return out(f"Today you have {total} of study: {parts[0]}.", view="study")
        listed = f"{', '.join(parts)}, and {len(left) - 4} more" if len(left) > 4 else voice.join_words(parts)
        return out(f"Today you have {total} of study: {listed}. Start with {parts[0]}.", view="study")
    if intent == "exam":
        exams = upcoming_exams(s, today)
        if not exams:
            return out("I don't see any upcoming exams. Add them in Study or Tasks.")
        words = {w for w in voice.norm(text).split() if len(w) > 1 and w not in STOPWORDS}
        match = next((e for e in exams if words & set(voice.norm(e["title"]).split())), None)
        e = match or exams[0]
        days = (e["day"] - today).days
        first = (f"{'Your' if match else 'Your next exam is'} {e['title']}" + (" is" if match else "")
                 + f" {voice.when_words(e['day'], today)}{voice.time_words(e['time'])}"
                 + (f", in {days} days" if days >= 2 else "") + ".")
        rest = [x for x in exams if x is not e][:2] if not match else []
        if rest:
            first += " After that: " + voice.join_words([f"{x['title']} {voice.when_words(x['day'], today)}" for x in rest]) + "."
        return out(first)
    if intent == "due":
        week_end = (today + timedelta(days=7)).isoformat()
        dls = [d for d in map(deadline_json, s.db.list_deadlines()) if d["dueDate"] <= week_end]
        if not dls:
            return out("Nothing is due in the next week.")
        items = [f"{d['title']} {spoken_due(d, today)}" for d in dls[:4]]
        more = f", and {len(dls) - 4} more" if len(dls) > 4 else ""
        n = len(dls)
        return out(f"{n} {'thing is' if n == 1 else 'things are'} due this week: {'; '.join(items)}{more}.", view="tasks")
    if intent == "messages":
        pending = s.db.list_approvals("pending")
        if not pending:
            return out("No new messages need you. You're all caught up.")
        who = [f"{r['sender']} on {CHANNEL_NAMES.get(r['channel'], r['channel'])}" for r in pending[:4]]
        n = len(pending)
        names = f"{', '.join(who)}, and {n - 4} more" if n > 4 else voice.join_words(who)
        return out(f"{n} {'reply is' if n == 1 else 'replies are'} waiting: {names}. "
                   "Say go through my replies to handle them by voice.")
    if intent == "brief":
        b = build_brief(s)
        parts = [voice.greeting()]
        if b["pending"]:
            n = b["pending"]
            parts.append(f"{n} {'reply needs' if n == 1 else 'replies need'} you.")
        if b["overdue"]:
            parts.append(f"Overdue: {voice.join_words([d['title'] for d in b['overdue'][:3]])}.")
        if b["today"]:
            parts.append(f"Due today: {voice.join_words([d['title'] + voice.time_words(d['dueTime']) for d in b['today'][:3]])}.")
        if b["tomorrow"]:
            parts.append(f"Tomorrow: {voice.join_words([d['title'] for d in b['tomorrow'][:3]])}.")
        left = [x for x in b["study"] if not x["done"]]
        if left:
            parts.append(f"Study today: {voice.minutes_words(sum(x['minutes'] for x in left))}, "
                         f"starting with {left[0]['subject']}.")
        if b["quiet"]["active"]:
            parts.append("Quiet mode is on.")
        if len(parts) == 1:
            parts.append("Nothing needs you right now. Good time to study.")
        elif b["pending"]:
            parts.append("Say go through my replies to handle them.")
        return out(" ".join(parts))
    return out("Sorry, I didn't get that. " + voice.HELP)


@router.post("/talk")
def voice_talk(body: VoiceIn, s: Svc):
    """Answer a short spoken question from your own data: {say, view?, action?, end?}."""
    return talk_answer(s, " ".join(body.text.split()))


@router.post("/command")
def voice_command(body: VoiceIn):
    """What you said while Aide reads you a reply: {cmd, instruction?, when?, confirm}."""
    return {**voice.reply_command(body.text), "confirm": voice.confirm_answer(body.text)}
