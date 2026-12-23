"""The JSON shapes the app relies on. FastAPI checks responses against these and puts them in the OpenAPI
schema; `python -m aide.export_types` turns that into web/src/api/schema.ts, so app and server can't disagree."""
from __future__ import annotations

from typing import Literal, NotRequired, TypedDict

Approval = TypedDict("Approval", {
    "id": int, "messageId": int, "channel": str, "from": str, "original": str, "draft": str, "tone": str,
    "bucket": Literal["auto", "ask", "never"], "bucketLabel": str, "reason": str,
    "confidence": Literal["high", "medium", "low"],
    "status": Literal["pending", "sending", "sent", "rejected"],
    "sendAt": str | None, "createdAt": str, "updatedAt": str, "snoozeUntil": str | None,
    "autoSent": bool, "urgent": bool,
})  # the call form, because "from" is a Python keyword


class Deadline(TypedDict):
    id: int
    title: str
    kind: Literal["exam", "assignment", "meeting", "payment", "other"]
    kindLabel: str
    dueDate: str
    dueTime: str | None
    source: str
    sender: str | None
    channel: str | None
    done: bool


class StudySession(TypedDict):
    id: int
    subjectId: int
    subject: str
    topic: str
    kind: str
    day: str
    minutes: int
    done: bool


class Quiet(TypedDict):
    active: bool
    until: str | None
    started: str | None
    allow: list[str]
    held: int


class Brief(TypedDict):
    date: str
    headline: str
    pending: int
    snoozed: int
    urgent: list[Approval]
    overdue: list[Deadline]
    today: list[Deadline]
    tomorrow: list[Deadline]
    thisWeek: list[Deadline]
    study: list[StudySession]
    foodOpen: int
    handledYesterday: int
    quiet: Quiet


class Stats(TypedDict):
    handledToday: int
    pending: int
    timeSavedMinutes: int
    streakDays: int
    timeSavedWeek: list[int]


class Profile(TypedDict):
    name: str
    formOfAddress: str
    availability: str
    needsConfirming: list[str]
    exampleReplies: int
    learnedReplies: int


class Health(TypedDict):
    ok: bool
    app: str  # tells the launcher this is Aide 2
    pid: int
    drafter: str
    model: str | None
    gmail: bool
    undoSeconds: float
    laptop: bool  # false on a paired phone


Activity = TypedDict("Activity", {
    "id": int, "channel": str, "from": str, "status": Literal["sent", "skipped"], "text": str, "original": str,
    "at": str, "transport": str | None, "edited": bool, "learned": bool, "auto": bool,
})  # transport "mock" = recorded here only; the channel isn't connected


class Rules(TypedDict):
    auto: list[str]
    ask: list[str]
    never: list[str]
    hardRules: list[str]


class AutoSend(TypedDict):
    enabled: bool
    dailyCap: int
    sentToday: int


Learned = TypedDict("Learned", {"id": int, "from": str, "channel": str, "group": str, "message": str,
                                "aiDraft": str, "reply": str, "at": str})


class StudySettings(TypedDict):
    dailyMinutes: int


class Subject(TypedDict):
    id: int
    name: str
    examDate: str
    topics: list[str]
    minutesPerTopic: int


class ExamSuggestion(TypedDict):
    title: str
    dueDate: str


class Study(TypedDict):
    settings: StudySettings
    subjects: list[Subject]
    sessions: list[StudySession]
    today: list[StudySession]
    warnings: list[str]
    suggestions: list[ExamSuggestion]


class SetupStep(TypedDict):
    state: Literal["done", "todo", "problem"]
    detail: str


class GmailSetup(TypedDict):
    state: Literal["needs_file", "needs_signin", "waiting", "connected", "problem"]
    detail: str
    lastCheck: str | None


class Setup(TypedDict):
    claude: SetupStep
    about: SetupStep
    gmail: GmailSetup
    data: SetupStep  # replies and examples brought over from Aide 1


class Device(TypedDict):
    id: str
    name: str
    created: str


class PhoneAccess(TypedDict):
    state: Literal["missing", "signed_out", "off", "on", "error"]
    host: str | None
    detail: str
    url: str | None
    devices: list[Device]
    problem: NotRequired[str]
    problemUrl: NotRequired[str | None]


class PairingCode(TypedDict):
    pin: str
    expires: str
