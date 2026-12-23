"""Study planner: exams and topics in, a day-by-day plan out (aide/core/planner.py does the planning)."""
from __future__ import annotations

import json
from datetime import date, datetime

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from ..db.store import iso, utcnow
from ..services import Services, clean_list
from .deps import Svc, not_found

router = APIRouter(prefix="/api/study")


class SubjectIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    name: str = Field(min_length=1, max_length=80)
    exam_date: date = Field(alias="examDate")
    topics: list[str] = Field(default_factory=list, max_length=60)
    minutes_per_topic: int = Field(default=60, alias="minutesPerTopic", ge=15, le=240)


class SubjectPatch(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    name: str | None = Field(default=None, min_length=1, max_length=80)
    exam_date: date | None = Field(default=None, alias="examDate")
    topics: list[str] | None = Field(default=None, max_length=60)
    minutes_per_topic: int | None = Field(default=None, alias="minutesPerTopic", ge=15, le=240)


class StudySettingsIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    daily_minutes: int = Field(alias="dailyMinutes", ge=30, le=720)


class SessionPatch(BaseModel):
    done: bool


def topics(items: list[str]) -> list[str]:
    return clean_list(items, limit=120)


def study_json(s: Services) -> dict:
    today = datetime.now().date()
    subs = s.subjects()
    planned = {x["name"].casefold() for x in subs}
    # Exams Aide found in your messages that aren't in the plan yet.
    suggestions = [{"title": r["title"], "dueDate": r["due_date"]} for r in s.db.list_deadlines()
                   if r["kind"] == "exam" and r["due_date"] > today.isoformat()
                   and not any(p in r["title"].casefold() for p in planned)]
    with s.db.lock:
        rows = s.db.conn.execute("SELECT * FROM study_sessions WHERE day >= ? OR done = 1 ORDER BY day, kind DESC, id",
                                 (today.isoformat(),)).fetchall()
    levels = s.study.levels()
    return {"settings": {"dailyMinutes": s.study_settings()["daily_minutes"]},
            "subjects": [{"id": x["id"], "name": x["name"], "examDate": x["exam_date"].isoformat(), "topics": x["topics"],
                          "minutesPerTopic": x["minutes_per_topic"], "quizDue": s.study.due_count(x["id"]),
                          "notes": s.study.notes(x["id"]),
                          "levels": [{"topic": t, **v} for (sid, t), v in levels.items() if sid == x["id"]]} for x in subs],
            "quizReady": s.drafter.kind == "claude",
            "sessions": [s.session_json(r) for r in rows],
            "today": s.study_today(),
            "warnings": s.db.get_setting("study_warnings", []) or [],
            "suggestions": suggestions[:5]}


@router.get("")
def get_study(s: Svc):
    return study_json(s)


@router.post("/subjects", status_code=201)
def add_subject(body: SubjectIn, s: Svc):
    with s.db.lock:
        s.db.conn.execute(
            "INSERT INTO study_subjects (name, exam_date, topics, minutes_per_topic, created_at) VALUES (?, ?, ?, ?, ?)",
            (" ".join(body.name.split()), body.exam_date.isoformat(), json.dumps(topics(body.topics)),
             body.minutes_per_topic, iso(utcnow())))
        s.db.conn.commit()
    s.replan()
    return study_json(s)


@router.patch("/subjects/{subject_id}")
def edit_subject(subject_id: int, body: SubjectPatch, s: Svc):
    fields = {}
    for k in body.model_fields_set:
        v = getattr(body, k)
        if v is None:
            continue
        fields[k] = (v.isoformat() if isinstance(v, date) else json.dumps(topics(v)) if k == "topics"
                     else " ".join(v.split()) if isinstance(v, str) else v)
    with s.db.lock:
        if not s.db.conn.execute("SELECT 1 FROM study_subjects WHERE id = ?", (subject_id,)).fetchone():
            raise not_found()
        if fields:
            s.db.conn.execute(f"UPDATE study_subjects SET {', '.join(f'{k} = ?' for k in fields)} WHERE id = ?",
                              (*fields.values(), subject_id))
            if "name" in fields:
                s.db.conn.execute("UPDATE study_sessions SET subject = ? WHERE subject_id = ?", (fields["name"], subject_id))
            s.db.conn.commit()
    s.replan()
    return study_json(s)


@router.delete("/subjects/{subject_id}")
def delete_subject(subject_id: int, s: Svc):
    with s.db.lock:
        s.db.conn.execute("DELETE FROM study_sessions WHERE subject_id = ?", (subject_id,))  # notes and quizzes go with it too
        cur = s.db.conn.execute("DELETE FROM study_subjects WHERE id = ?", (subject_id,))
        s.db.conn.commit()
    if not cur.rowcount:
        raise not_found()
    s.replan()
    return study_json(s)


@router.put("/settings")
def put_study_settings(body: StudySettingsIn, s: Svc):
    s.db.set_setting("study", {"daily_minutes": body.daily_minutes})
    s.replan()
    return study_json(s)


@router.patch("/sessions/{session_id}")
def tick_session(session_id: int, body: SessionPatch, s: Svc):
    with s.db.lock:
        cur = s.db.conn.execute("UPDATE study_sessions SET done = ? WHERE id = ?", (int(body.done), session_id))
        s.db.conn.commit()
    if not cur.rowcount:
        raise not_found()
    return study_json(s)


@router.post("/replan")
def post_replan(s: Svc):
    s.replan()
    return study_json(s)
