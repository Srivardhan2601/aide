"""Google sign-in (laptop only) and Calendar."""
from __future__ import annotations

import uuid
from datetime import datetime, time, timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from ..channels import google
from ..channels.calendar import event_for, parse_event
from ..core.availability import clock, day_name
from ..services import deadline_json
from .deps import LaptopOnly, Svc, not_found

router = APIRouter(prefix="/api")
HHMM = r"^([01]\d|2[0-3]):[0-5]\d$"
Minutes = Annotated[int, Field(ge=15, le=480)]


# ----- the Google sign-in -----------------------------------------------------------
def google_json(s) -> dict:
    return {"client": google.CREDENTIALS_FILE.is_file(), "waiting": s.google.waiting,
            "gmail": s.gmail is not None, "calendar": s.calendar is not None,
            "problem": s.google.problem or s.google_problem}


@router.get("/google", dependencies=[LaptopOnly])
def get_google(s: Svc):
    return google_json(s)


@router.post("/google/client", dependencies=[LaptopOnly])
async def put_client(request: Request, s: Svc):
    raw = await request.body()
    try:
        if len(raw) > 20_000:
            raise ValueError("That isn't the file from Google Cloud: it's too big.")
        import json
        try:
            data = json.loads(raw)
        except ValueError:
            raise ValueError("That isn't the file from Google Cloud. Download the JSON for your Desktop app client.") from None
        google.save_client(data)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    return google_json(s)


@router.post("/google/connect", dependencies=[LaptopOnly])
def connect(s: Svc):
    if not google.CREDENTIALS_FILE.is_file():
        raise HTTPException(409, "Add the file from Google Cloud first")
    s.google.start()
    return google_json(s)


@router.post("/google/check", dependencies=[LaptopOnly])
def check(s: Svc):
    s.check_google(force=True)
    return google_json(s)


@router.post("/google/disconnect", dependencies=[LaptopOnly])
def disconnect(s: Svc):
    google.forget()
    s.disconnect_google()
    return google_json(s)


# ----- calendar ----------------------------------------------------------------------
class HoursIn(BaseModel):
    start: str = Field(pattern=HHMM)
    end: str = Field(pattern=HHMM)


class EventIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    deadline_id: int = Field(alias="deadlineId")
    minutes: Minutes = 60


@router.get("/calendar")
def get_calendar(s: Svc):
    start, end = s.free_hours()
    return {"connected": s.calendar is not None, "checked": s.calendar is not None and s.calendar.busy() is not None,
            "hours": {"start": f"{start:%H:%M}", "end": f"{end:%H:%M}"}}


@router.put("/calendar/hours")
def put_hours(body: HoursIn, s: Svc):
    a, b = time.fromisoformat(body.start), time.fromisoformat(body.end)
    if datetime.combine(datetime.min, b) - datetime.combine(datetime.min, a) < timedelta(hours=1):
        raise HTTPException(422, "Leave at least an hour between the start and the end")
    s.db.set_setting("calendar_hours", {"start": body.start, "end": body.end})
    s.replan_if_calendar_changed()
    return get_calendar(s)


def _task(s, deadline_id: int):
    d = s.db.get_deadline(deadline_id)
    if not d:
        raise not_found()
    if s.calendar is None:
        raise HTTPException(409, "Google Calendar isn't connected")
    return d


@router.get("/calendar/preview")
def preview(s: Svc, deadline_id: int = Query(alias="deadlineId"), minutes: Minutes = 60):
    """Exactly what would be added, and what's already there. Adds nothing."""
    e = parse_event(event_for(_task(s, deadline_id), minutes))
    a, b = e["start"], e["end"]
    until = clock(b) if a.date() == b.date() else f"{day_name(b.date())}, {clock(b)}"
    same = [x for x in s.calendar.events if x["start"] < (b if not e["allDay"] else a + timedelta(days=1)) and x["end"] > a]
    return {"title": e["title"], "when": f"{day_name(a.date())}, " + ("all day" if e["allDay"] else f"{clock(a)} to {until}"),
            "allDay": e["allDay"], "blocks": e["busy"], "overlaps": [x["title"] for x in same][:4]}


@router.post("/calendar/events", status_code=201)
def add_event(body: EventIn, s: Svc):
    """The only place Aide writes to your calendar: one task, when you press Add."""
    with s.calendar_lock:
        d = _task(s, body.deadline_id)
        if d["on_calendar"]:
            raise HTTPException(409, "That's already on your calendar")
        event_id = d["calendar_id"] or f"aide{uuid.uuid4().hex}"
        s.db.update_deadline(d["id"], calendar_id=event_id)
        try:
            if not s.calendar.add(event_id, event_for(d, body.minutes)):
                event_id = f"aide{uuid.uuid4().hex}"
                s.db.update_deadline(d["id"], calendar_id=event_id)
                s.calendar.add(event_id, event_for(d, body.minutes))
        except Exception as e:  # noqa: BLE001
            raise HTTPException(502, google.explain(e) or "Couldn't reach Google Calendar. It's safe to try again.") from None
        s.db.update_deadline(d["id"], on_calendar=1)
    s.check_google(force=True)
    return deadline_json(s.db.get_deadline(d["id"]))
