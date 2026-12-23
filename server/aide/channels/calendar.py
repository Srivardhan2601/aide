"""Google Calendar: know when you're busy, and add an event after you approve it.

Events are kept in memory only, never in Aide's database or backups. Aide never edits or deletes an
event, and never invites anyone.
"""
from __future__ import annotations

import threading
import time as clock
from datetime import date, datetime, timedelta

DAYS_AHEAD = 60
FRESH_SECONDS = 1800  # older than this, Aide doesn't claim to know when you're free


def local(iso_text: str) -> datetime:
    return datetime.fromisoformat(iso_text).astimezone().replace(tzinfo=None)


def parse_event(e: dict) -> dict | None:
    """{title, start, end, allDay, busy} in local time, or None for things that aren't events to you."""
    if e.get("status") == "cancelled" or e.get("eventType") in ("workingLocation", "birthday"):
        return None
    if any(a.get("self") and a.get("responseStatus") == "declined" for a in e.get("attendees", [])):
        return None
    start, end = e.get("start", {}), e.get("end", {})
    all_day = "date" in start
    if all_day:
        a, b = (datetime.combine(date.fromisoformat(x["date"]), datetime.min.time()) for x in (start, end))
    elif "dateTime" in start and "dateTime" in end:
        a, b = local(start["dateTime"]), local(end["dateTime"])
    else:
        return None
    return {"title": e.get("summary") or "(no title)", "start": a, "end": b, "allDay": all_day,
            "busy": e.get("transparency") != "transparent"}  # "Show as: Free" in Google Calendar


class Calendar:
    def __init__(self, service):
        self.service = service
        self.lock = threading.Lock()  # Google's client isn't safe to share between threads
        self.events: list[dict] = []
        self.synced: datetime | None = None
        self._at = 0.0

    def refresh(self) -> None:
        first = datetime.combine(datetime.now().date(), datetime.min.time())
        out, page = [], None
        with self.lock:
            while True:
                res = self.service.events().list(
                    calendarId="primary", singleEvents=True, orderBy="startTime", maxResults=250, pageToken=page,
                    timeMin=first.astimezone().isoformat(),
                    timeMax=(first + timedelta(days=DAYS_AHEAD)).astimezone().isoformat()).execute()
                out += filter(None, map(parse_event, res.get("items", [])))
                page = res.get("nextPageToken")
                if not page:
                    break
            self.events, self.synced, self._at = out, datetime.now(), clock.monotonic()

    def age(self) -> float:
        return clock.monotonic() - self._at if self.synced else float("inf")

    def busy(self) -> list[tuple[datetime, datetime]] | None:
        """Your busy times, or None if Aide hasn't been able to check lately."""
        if self.age() > FRESH_SECONDS:
            return None
        return [(e["start"], e["end"]) for e in self.events if e["busy"]]

    def add(self, event_id: str, body: dict) -> bool:
        """Add an event under a chosen id, so trying again after a lost connection can't add it twice.
        False if you've since deleted that one in Google Calendar (a new id is needed)."""
        from googleapiclient.errors import HttpError
        with self.lock:
            try:
                self.service.events().insert(calendarId="primary", body={**body, "id": event_id}, sendUpdates="none").execute()
                return True
            except HttpError as e:
                if str(e.resp.status) != "409":  # 409: it's already there
                    raise
            got = self.service.events().get(calendarId="primary", eventId=event_id).execute()
            return got.get("status") != "cancelled"


def event_for(deadline, minutes: int) -> dict:
    """The event for a task. Exams and meetings start at their time and block it; things that are due
    end at their time and leave you free; without a time it's an all-day note."""
    day = date.fromisoformat(deadline["due_date"])
    body = {"summary": deadline["title"], "description": "Added from Aide."}
    if not deadline["due_time"]:
        return {**body, "start": {"date": day.isoformat()}, "end": {"date": (day + timedelta(days=1)).isoformat()},
                "transparency": "transparent"}
    at, length = datetime.combine(day, datetime.strptime(deadline["due_time"], "%H:%M").time()), timedelta(minutes=minutes)
    happens = deadline["kind"] in ("exam", "meeting")
    a, b = (at, at + length) if happens else (at - length, at)
    return {**body, "start": {"dateTime": a.astimezone().isoformat()}, "end": {"dateTime": b.astimezone().isoformat()},
            "transparency": "opaque" if happens else "transparent"}
