"""Today and Tasks: quiet mode, deadlines, the daily brief, the weekly recap and quick capture."""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from ..config import MINUTES_PER_REPLY
from ..core import deadlines as deadlines_mod
from ..core import food
from ..db.store import iso, local_day, parse_iso, streak, utcnow
from ..services import Services, clean_list, deadline_json, food_json, is_urgent, load_food_profile
from .deps import Svc, not_found

router = APIRouter(prefix="/api")

HHMM = r"^([01]\d|2[0-3]):[0-5]\d$"
Kind = Literal["exam", "assignment", "meeting", "payment", "other"]

# "order 2 dosa from MTR", "get me a coffee", "...on swiggy" (but not "in order to submit")
FOOD_INTENT = re.compile(r"^\s*(?:please\s+)?(?:order|get me)\b|\b(?:swiggy|zomato)\b", re.I)
FOOD_INTENT_PREFIX = re.compile(r"^\s*(?:please\s+)?(?:order|get me)\s+(?:me\s+)?(?:some\s+)?", re.I)


class QuietIn(BaseModel):
    until: datetime | None = None          # null turns quiet mode off
    allow: list[str] | None = Field(default=None, max_length=20)


class DeadlineIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    title: str = Field(min_length=1, max_length=120)
    kind: Kind = "other"
    due_date: date = Field(alias="dueDate")
    due_time: str | None = Field(default=None, alias="dueTime", pattern=HHMM)


class DeadlinePatch(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    title: str | None = Field(default=None, min_length=1, max_length=120)
    kind: Kind | None = None
    due_date: date | None = Field(default=None, alias="dueDate")
    due_time: str | None = Field(default=None, alias="dueTime", pattern=HHMM)
    done: bool | None = None


class CaptureIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


def fmt_minutes(m: int) -> str:
    h, mm = divmod(m, 60)
    return f"{h}h {mm}m" if h and mm else f"{h}h" if h else f"{mm}m"


# ----- quiet mode -------------------------------------------------------------
@router.get("/quiet")
def get_quiet(s: Svc):
    return s.quiet_state()


@router.put("/quiet")
def put_quiet(body: QuietIn, s: Svc):
    """Turn quiet mode on (until a time) or off (until = null), and/or set who can still reach you."""
    q = s.db.get_setting("quiet", {}) or {}
    if "until" in body.model_fields_set:
        if body.until is None:
            q.update(until=None, started=None)
        else:
            until = body.until if body.until.tzinfo else body.until.astimezone()
            if until <= utcnow():
                raise HTTPException(422, "Quiet mode has to end in the future")
            if not s.quiet_state()["active"]:
                q["started"] = iso(utcnow())
            q["until"] = iso(until)
    if body.allow is not None:
        q["allow"] = clean_list(body.allow)[:20]
    s.db.set_setting("quiet", q)
    return s.quiet_state()


# ----- deadlines ----------------------------------------------------------------
@router.get("/deadlines")
def list_deadlines(s: Svc, include_done: bool = False):
    return [deadline_json(r) for r in s.db.list_deadlines(include_done)]


@router.post("/deadlines", status_code=201)
def add_deadline(body: DeadlineIn, s: Svc):
    did = s.db.add_deadline(title=" ".join(body.title.split()), kind=body.kind, due_date=body.due_date.isoformat(),
                            due_time=body.due_time)
    return deadline_json(s.db.get_deadline(did))


@router.patch("/deadlines/{deadline_id}")
def edit_deadline(deadline_id: int, body: DeadlinePatch, s: Svc):
    if not s.db.get_deadline(deadline_id):
        raise not_found()
    fields = {}
    for k in body.model_fields_set:
        v = getattr(body, k)
        if v is None and k != "due_time":  # only the time can be cleared
            continue
        fields[k] = int(v) if k == "done" else (v.isoformat() if isinstance(v, date) else v)
    if "title" in fields:
        fields["title"] = " ".join(fields["title"].split())
    if fields:
        s.db.update_deadline(deadline_id, **fields)
    return deadline_json(s.db.get_deadline(deadline_id))


@router.delete("/deadlines/{deadline_id}", status_code=204)
def delete_deadline(deadline_id: int, s: Svc):
    if not s.db.delete_deadline(deadline_id):
        raise not_found()


# ----- quick capture (typed or spoken) ------------------------------------------
def capture_text(s: Services, text: str) -> dict:
    """Route a quick note: a food order plans a cart, a dated deadline/exam is added to Tasks,
    anything else is kept as a note for the chat."""
    text = " ".join(text.split())
    if FOOD_INTENT.search(text):
        prefs = load_food_profile()
        plan = food.parse_request(FOOD_INTENT_PREFIX.sub("", text), prefs)
        if plan["items"]:
            oid = s.db.add_food_order(request=text, **plan)
            return {"kind": "food", "order": food_json(s.db.get_food_order(oid), prefs)}
    found = deadlines_mod.extract(text)
    if found:
        did = s.db.add_deadline(**found[0], source="manual")
        if did:
            return {"kind": "deadline", "deadline": deadline_json(s.db.get_deadline(did))}
    return {"kind": "note"}


@router.post("/capture")
def capture(body: CaptureIn, s: Svc):
    return capture_text(s, body.text)


# ----- brief, stats, weekly -----------------------------------------------------
def build_brief(s: Services) -> dict:
    """Today at a glance: what needs you, what's due, and anything left open."""
    db, today = s.db, datetime.now().date()
    tomorrow, week_end = today + timedelta(days=1), today + timedelta(days=7)
    dls = [deadline_json(r) for r in db.list_deadlines()]
    when = lambda d: date.fromisoformat(d["dueDate"])  # noqa: E731
    overdue = [d for d in dls if when(d) < today]
    due_today = [d for d in dls if when(d) == today]
    due_tomorrow = [d for d in dls if when(d) == tomorrow]
    this_week = [d for d in dls if tomorrow < when(d) <= week_end]
    quiet = s.quiet_state()
    pending = db.list_approvals("pending")
    urgent = [r for r in pending if is_urgent(r["sender"], r["original"], quiet["allow"])]
    food_open = sum(1 for o in db.list_food_orders() if o["status"] in ("planned", "approved"))

    parts = []
    if pending:
        parts.append(f"{len(pending)} {'reply needs' if len(pending) == 1 else 'replies need'} you")
    if overdue:
        parts.append(f"{len(overdue)} overdue")
    if due_today:
        parts.append(f"{len(due_today)} due today")
    if any(d["kind"] == "exam" for d in due_tomorrow):
        parts.append("exam tomorrow")
    elif due_tomorrow:
        parts.append(f"{len(due_tomorrow)} due tomorrow")
    study = s.study_today()
    study_left = [x for x in study if not x["done"]]
    if study_left:
        parts.append(f"{fmt_minutes(sum(x['minutes'] for x in study_left))} of study")
    return {
        "date": today.isoformat(),
        "headline": " · ".join(parts) if parts else "Nothing needs you right now.",
        "pending": len(pending),
        "snoozed": len(db.snoozed()),
        "urgent": [s.aj(r) for r in urgent][:3],
        "overdue": overdue, "today": due_today, "tomorrow": due_tomorrow, "thisWeek": this_week,
        "study": study,
        "exams": [{"title": e["title"], "date": e["day"].isoformat(), "time": e["time"], "days": (e["day"] - today).days}
                  for e in s.exams()][:4],
        "quizDue": s.study.due_count(),
        "calendar": s.calendar_today(), "problems": s.problems(),
        "foodOpen": food_open,
        "handledYesterday": db.handled_by_day().get((today - timedelta(days=1)).isoformat(), 0),
        "quiet": quiet,
    }


@router.get("/brief")
def brief(s: Svc):
    return build_brief(s)


@router.get("/stats")
def stats(s: Svc):
    handled = s.db.handled_by_day()
    today = datetime.now().date()
    week_days = [today - timedelta(days=i) for i in range(6, -1, -1)]  # oldest first, today last
    handled_today = handled.get(local_day(today), 0)
    return {
        "handledToday": handled_today,
        "pending": s.db.count_status("pending"),
        "timeSavedMinutes": handled_today * MINUTES_PER_REPLY,
        "streakDays": streak(handled, today),
        "timeSavedWeek": [handled.get(d.isoformat(), 0) * MINUTES_PER_REPLY for d in week_days],
    }


@router.get("/weekly")
def weekly(s: Svc):
    """The last 7 days (today included) compared with the 7 before."""
    today = datetime.now().date()
    start = today - timedelta(days=6)
    w = s.db.week_data(iso(datetime.combine(start, datetime.min.time()).astimezone()))
    week = [start + timedelta(days=i) for i in range(7)]
    per_day = [{"date": d.isoformat(), "handled": w["days"].get(d.isoformat(), (0, 0))[0]} for d in week]
    handled = sum(d["handled"] for d in per_day)
    skipped = sum(w["days"].get(d.isoformat(), (0, 0))[1] for d in week)
    prev = sum(w["days"].get((start - timedelta(days=i)).isoformat(), (0, 0))[0] for i in range(1, 8))
    waits = sorted((parse_iso(sent) - parse_iso(created)).total_seconds() / 60 for created, sent in w["reply_times"])
    busiest = max(per_day, key=lambda d: d["handled"]) if handled else None
    done = sum(1 for r in s.db.list_deadlines(include_done=True)
               if r["done"] and start.isoformat() <= r["due_date"] <= (today + timedelta(days=7)).isoformat())
    return {
        "from": start.isoformat(), "to": today.isoformat(),
        "days": per_day,
        "handled": handled, "previousWeek": prev,
        "received": w["received"], "skipped": skipped, "edited": w["edited"],
        "timeSavedMinutes": handled * MINUTES_PER_REPLY,
        "medianReplyMinutes": round(waits[len(waits) // 2]) if waits else None,
        "busiestDay": busiest["date"] if busiest else None,
        "topPeople": [{"name": t["sender"], "channel": t["channel"], "messages": t["n"]} for t in w["top"]],
        "deadlinesDone": done,
    }
