"""When you're free, worked out from your calendar's busy times. Pure logic: no Google code here.

Times are naive local datetimes throughout. What leaves this module for a draft is only open times,
never what you're busy with.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from .deadlines import find_date, find_time

Span = tuple[datetime, datetime]
MIN_GAP = timedelta(minutes=30)
MEETING = timedelta(hours=1)
LOOK_AHEAD_DAYS = 28

# Asking for your time. Deliberately narrow: "feel free" and "thanks for the call" aren't questions about it.
ASKS = re.compile(
    r"\b(when|what time|which day|what day)\b[^.?!]{0,40}\b(free|available|meet|call|talk|works?|suits?)\b"
    r"|\b(are|r|will|would|if|is) (you|u|ya)( \w+){0,2} (free|available|around)\b|\b(you|u) (free|available)\b"
    r"|\b(can|could|shall|should) we( \w+){0,2} (meet|talk|call|catch up|sync)\b"
    r"|\byour availability\b"
    r"|\b(schedule|set up|book|arrange|find) (a|an|our|some|the)?\s?(\w+ )?(call|meeting|chat|time|interview|slot)\b")
INVITES = re.compile(r"\b(coming|joining|attending|attend|join|come)\b")


@dataclass
class Availability:
    """What a draft may say about your time."""
    slots: list[Span] = field(default_factory=list)
    asked: datetime | None = None  # the time they named, if any
    clash: bool = False            # you're busy at that time


def merge(busy: list[Span]) -> list[Span]:
    out: list[Span] = []
    for a, b in sorted(busy):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


def gaps(day: date, busy: list[Span], start: time, end: time, now: datetime | None = None) -> list[Span]:
    """Free stretches of 30+ minutes on `day` between `start` and `end` (from `now` on, if given)."""
    at, stop = datetime.combine(day, start), datetime.combine(day, end)
    if now and now > at:
        at = now.replace(second=0, microsecond=0)
        at += timedelta(minutes=-at.minute % 15)  # next quarter hour
    out = []
    for a, b in merge(busy):
        if b <= at or a >= stop:
            continue
        if a - at >= MIN_GAP:
            out.append((at, a))
        at = max(at, b)
    if stop - at >= MIN_GAP:
        out.append((at, stop))
    return out


def free_minutes(day: date, busy: list[Span], start: time, end: time) -> int:
    return int(sum(((b - a) for a, b in gaps(day, busy, start, end)), timedelta()).total_seconds() // 60)


def is_busy(busy: list[Span], at: datetime, length: timedelta = MEETING) -> bool:
    return any(a < at + length and b > at for a, b in busy)


def for_message(text: str, busy: list[Span], start: time, end: time, now: datetime) -> Availability | None:
    """What your calendar says about this message, or None if it isn't about your time."""
    t = " ".join(text.lower().split())
    asks = bool(ASKS.search(t))
    if not asks and not INVITES.search(t):
        return None
    found, at = find_date(t, now.date()), find_time(t)
    day = found[0] if found and 0 <= (found[0] - now.date()).days <= LOOK_AHEAD_DAYS else None
    if found and not day:
        return None  # too far ahead (or past) to say anything
    asked = datetime.combine(day, at) if day and at else None
    clash = bool(asked) and is_busy(busy, asked)
    if not asks and not clash:
        return None  # an ordinary invitation you're free for
    days = [day] if day else [now.date() + timedelta(days=i) for i in range(5)]
    slots = [s for d in days for s in gaps(d, busy, start, end, now)[:2]][:3]
    return Availability(slots=slots, asked=asked, clash=clash)


def clock(t: datetime) -> str:
    return f"{t.hour % 12 or 12}{f':{t.minute:02d}' if t.minute else ''} {'AM' if t.hour < 12 else 'PM'}"


def day_name(d: date) -> str:
    return f"{d:%a} {d.day} {d:%b}"


def slot_text(s: Span) -> str:
    return f"{day_name(s[0].date())}, {clock(s[0])} to {clock(s[1])}"


def offer(slots: list[Span]) -> str:
    out: list[str] = []
    for i, s in enumerate(slots):  # say the day once: "Thu 24 Dec, 9 AM to 6 PM or 8 PM to 9 PM"
        same_day = i and slots[i - 1][0].date() == s[0].date()
        out.append(slot_text(s).split(", ", 1)[1] if same_day else slot_text(s))
    return " or ".join(out)


def times_outside(draft: str, a: Availability) -> list[str]:
    """Clock times in a draft that aren't inside any open slot (or the time they asked about)."""
    out = []
    for m in re.finditer(r"\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b", draft, re.I):
        t = find_time(m.group(0).lower())
        if t and not (a.asked and t == a.asked.time()) and not any(x.time() <= t <= y.time() for x, y in a.slots):
            out.append(m.group(0))
    return out


def place(minutes: list[int], free: list[Span]) -> list[datetime | None]:
    """A start time for each session, in order, inside the free stretches. None where nothing fits."""
    left, out = list(free), []
    for m in minutes:
        need = timedelta(minutes=m)
        i = next((i for i, (a, b) in enumerate(left) if b - a >= need), None)
        out.append(left[i][0] if i is not None else None)
        if i is not None:
            left[i] = (left[i][0] + need, left[i][1])
    return out
