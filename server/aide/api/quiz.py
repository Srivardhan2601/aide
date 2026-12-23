"""Notes and quizzes for each study subject."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from ..core import quiz as quiz_core
from ..core.quiz import QuizError
from .deps import Svc, not_found
from .study import study_json

router = APIRouter(prefix="/api/study")


class NoteIn(BaseModel):
    title: str = Field(default="", max_length=120)
    text: str = Field(min_length=20, max_length=quiz_core.MAX_NOTE_CHARS)


class StartIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    subject_id: int = Field(alias="subjectId")
    topic: str | None = Field(default=None, max_length=120)


class AnswerIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    question_id: int = Field(alias="questionId")
    answer: str = Field(default="", max_length=3000)


class ScoreIn(BaseModel):
    score: Literal["right", "partly", "wrong"]


def _subject(s, subject_id: int) -> dict:
    sub = s.study.subject(subject_id)
    if not sub:
        raise not_found("That subject isn't there any more")
    return sub


def _try(work):
    try:
        return work()
    except QuizError as e:
        raise HTTPException(422, str(e)) from None


@router.post("/subjects/{subject_id}/notes", status_code=201)
def add_note(subject_id: int, body: NoteIn, s: Svc):
    _subject(s, subject_id)
    text = body.text.strip()
    title = " ".join(body.title.split()) or " ".join(text.split())[:60]
    _try(lambda: s.study.add_note(subject_id, title, text))
    return study_json(s)


@router.post("/subjects/{subject_id}/notes/pdf", status_code=201)
async def add_pdf(subject_id: int, request: Request, s: Svc, title: str = Query(default="Notes", max_length=200),
                  scan: bool = False):
    """A PDF as the raw request body. With scan=true Claude reads the pages (for scanned or handwritten notes)."""
    from fastapi.concurrency import run_in_threadpool

    _subject(s, subject_id)
    if int(request.headers.get("content-length") or 0) > quiz_core.MAX_PDF_BYTES:
        raise HTTPException(413, "That PDF is over 20 MB. Split it into smaller files.")
    data = await request.body()

    def work():
        text, pages = quiz_core.read_pdf(data)
        if scan and not text:
            if pages > quiz_core.MAX_SCAN_PAGES:
                raise QuizError(f"Claude can read up to {quiz_core.MAX_SCAN_PAGES} scanned pages at once. Split the PDF first.")
            text = s.study.quizzer().read_scan(data)
        if not text:
            return {"scanned": True, "pages": pages}
        s.study.add_note(subject_id, " ".join(title.removesuffix(".pdf").split())[:120] or "Notes", text)
        return study_json(s)
    return await run_in_threadpool(lambda: _try(work))


@router.get("/notes/{note_id}")
def get_note(note_id: int, s: Svc):
    rows = s.study._all("SELECT id, title, text FROM study_notes WHERE id = ?", note_id)
    if not rows:
        raise not_found()
    return rows[0]


@router.delete("/notes/{note_id}")
def delete_note(note_id: int, s: Svc):
    if not s.study._run("DELETE FROM study_notes WHERE id = ?", note_id):
        raise not_found()
    return study_json(s)


@router.post("/subjects/{subject_id}/find-topics")
def find_topics(subject_id: int, s: Svc):
    """Topics suggested from the notes. Changes nothing: you decide whether to use them."""
    _subject(s, subject_id)
    return {"topics": _try(lambda: s.study.find_topics(subject_id))}


@router.post("/quiz/start")
def start(body: StartIn, s: Svc):
    _subject(s, body.subject_id)
    return _try(lambda: s.study.start(body.subject_id, body.topic))


@router.post("/quiz/answer")
def answer(body: AnswerIn, s: Svc):
    q = s.study.question(body.question_id)
    if not q:
        raise not_found("That question isn't there any more")
    return _try(lambda: s.study.answer(q, body.answer.strip()))


@router.patch("/quiz/answers/{answer_id}", status_code=204)
def rescore(answer_id: int, body: ScoreIn, s: Svc):
    if not s.study.rescore(answer_id, body.score):
        raise not_found()


@router.delete("/quiz/questions/{question_id}", status_code=204)
def drop(question_id: int, s: Svc):
    if not s.study.drop(question_id):
        raise not_found()
