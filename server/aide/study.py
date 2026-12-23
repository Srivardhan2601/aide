"""Study help: notes per subject, quizzes from them, and which topics need more work.

core/quiz.py talks to Claude and core/recall.py decides when to ask again; this file joins them to the database.
"""
from __future__ import annotations

import json
import threading
from datetime import date

from .core import planner, quiz, recall
from .core.quiz import QuizError
from .db.store import iso, utcnow


class StudyHelp:
    def __init__(self, services):
        self.s, self.db = services, services.db
        self.making = threading.Lock()  # a double tap mustn't pay for two quizzes

    def quizzer(self) -> quiz.Quizzer:
        d = self.s.drafter
        if d.kind != "claude":
            raise QuizError("Quizzes need your Claude key. Settings, Setup shows how to add it.")
        return quiz.Quizzer(d.client, d.model, d.use_fallbacks)

    def _all(self, sql: str, *args) -> list[dict]:
        with self.db.lock:
            return [dict(r) for r in self.db.conn.execute(sql, args).fetchall()]

    def _run(self, sql: str, *args) -> int:
        with self.db.lock:
            cur = self.db.conn.execute(sql, args)
            self.db.conn.commit()
            return cur.lastrowid if sql.startswith("INSERT") else cur.rowcount

    def subject(self, subject_id: int) -> dict | None:
        return next((x for x in self.s.subjects() if x["id"] == subject_id), None)

    # ----- notes -----
    def notes(self, subject_id: int | None = None) -> list[dict]:
        rows = self._all("SELECT id, subject_id, title, LENGTH(text) AS n, created_at FROM study_notes ORDER BY id")
        return [{"id": r["id"], "subjectId": r["subject_id"], "title": r["title"], "chars": r["n"], "createdAt": r["created_at"]}
                for r in rows if subject_id in (None, r["subject_id"])]

    def add_note(self, subject_id: int, title: str, text: str) -> int:
        if len(text) > quiz.MAX_NOTE_CHARS:
            raise QuizError("Those notes are very long. Add them a chapter at a time.")
        return self._run("INSERT INTO study_notes (subject_id, title, text, created_at) VALUES (?, ?, ?, ?)",
                         subject_id, title, text, iso(utcnow()))

    def _pick_parts(self, subject_id: int) -> tuple[list[str], list[tuple[int, int]]]:
        """The parts of the notes quizzed least so far, in reading order: (texts, [(note id, part number)])."""
        found = []
        for r in self._all("SELECT id, text, used FROM study_notes WHERE subject_id = ? ORDER BY id", subject_id):
            used = json.loads(r["used"])
            found += [(used[i] if i < len(used) else 0, r["id"], i, p) for i, p in enumerate(quiz.parts(r["text"]))]
        chosen = sorted(sorted(found)[:quiz.PARTS_PER_QUIZ], key=lambda x: x[1:3])
        return [p for *_, p in chosen], [(n, i) for _, n, i, _ in chosen]

    def _mark_used(self, where: list[tuple[int, int]]) -> None:
        for note_id, i in where:
            for r in self._all("SELECT used FROM study_notes WHERE id = ?", note_id):
                used = json.loads(r["used"])
                used += [0] * (i + 1 - len(used))
                used[i] += 1
                self._run("UPDATE study_notes SET used = ? WHERE id = ?", json.dumps(used), note_id)

    def find_topics(self, subject_id: int) -> list[str]:
        texts = [r["text"] for r in self._all("SELECT text FROM study_notes WHERE subject_id = ? ORDER BY id", subject_id)]
        if not texts:
            raise QuizError("Add some notes first.")
        if sum(map(len, texts)) > quiz.MAX_NOTE_CHARS:
            raise QuizError("There are too many notes to read in one go. Type the topics yourself instead.")
        return self.quizzer().find_topics(self.subject(subject_id)["name"], texts)

    # ----- quizzes -----
    def start(self, subject_id: int, topic: str | None = None) -> dict:
        """An over of questions: the ones due again first, then new ones from the notes."""
        sub, today = self.subject(subject_id), date.today()
        with self.making:
            due = [q for q in self._all("SELECT * FROM quiz_questions WHERE subject_id = ? AND due <= ? ORDER BY due, id",
                                        subject_id, today.isoformat()) if topic in (None, q["topic"])]
            weak = {t for sid, t in self.weak() if sid == subject_id}
            due = sorted(due, key=lambda q: q["topic"] not in weak)[:quiz.OVER]
            note = None
            if len(due) < quiz.OVER:
                try:
                    due += self._make(sub, quiz.OVER - len(due), topic)
                except QuizError as e:
                    if not due:
                        raise
                    note = str(e)  # still ask the ones that are due
            if not due:
                raise QuizError("No new questions came out of these notes. Add more notes, or come back when some are due again.")
        return {"questions": [{"id": q["id"], "topic": q["topic"], "question": q["question"]} for q in due], "note": note}

    def _make(self, sub: dict, n: int, topic: str | None) -> list[dict]:
        texts, where = self._pick_parts(sub["id"])
        if not texts:
            raise QuizError("Add some notes for this subject first.")
        asked = [r["question"] for r in self._all("SELECT question FROM quiz_questions WHERE subject_id = ? ORDER BY id", sub["id"])]
        made = self.quizzer().make(sub["name"], sub["topics"], texts, asked, n, topic)
        self._mark_used(where)
        today = date.today().isoformat()
        for q in made:
            q["id"] = self._run("INSERT INTO quiz_questions (subject_id, topic, question, answer, quote, due, created_at) "
                                "VALUES (?, ?, ?, ?, ?, ?, ?)", sub["id"], q["topic"], q["question"], q["answer"], q["quote"],
                                today, iso(utcnow()))
        return made

    def question(self, question_id: int) -> dict | None:
        return next(iter(self._all("SELECT * FROM quiz_questions WHERE id = ?", question_id)), None)

    def answer(self, q: dict, given: str) -> dict:
        """Mark one answer. An empty one means "I don't know" and costs nothing."""
        got = (self.quizzer().mark(q["question"], q["answer"], q["quote"], given) if given
               else {"score": "wrong", "feedback": "No problem, that's what this is for. It'll come back tomorrow."})
        aid = self._run("INSERT INTO quiz_answers (question_id, answer, score, feedback, day) VALUES (?, ?, ?, ?, ?)",
                        q["id"], given, got["score"], got["feedback"], date.today().isoformat())
        self._after_score(q)
        return {"id": aid, **got, "answer": q["answer"], "quote": q["quote"]}

    def rescore(self, answer_id: int, score: str) -> bool:
        """You disagree with the mark: yours wins."""
        row = next(iter(self._all("SELECT question_id FROM quiz_answers WHERE id = ?", answer_id)), None)
        if not row:
            return False
        self._run("UPDATE quiz_answers SET score = ? WHERE id = ?", score, answer_id)
        self._after_score(self.question(row["question_id"]))
        return True

    def _after_score(self, q: dict) -> None:
        sub = self.subject(q["subject_id"])
        scores = [r["score"] for r in self._all("SELECT score FROM quiz_answers WHERE question_id = ? ORDER BY id", q["id"])]
        self._run("UPDATE quiz_questions SET due = ? WHERE id = ?",
                  recall.next_due(scores, date.today(), sub["exam_date"]).isoformat(), q["id"])
        self.replan_if_weak_changed()

    def drop(self, question_id: int) -> bool:
        ok = self._run("DELETE FROM quiz_questions WHERE id = ?", question_id) == 1
        self.replan_if_weak_changed()
        return ok

    # ----- what needs work -----
    def _by_topic(self) -> dict[tuple[int, str], list[dict]]:
        out: dict = {}
        for r in self._all("SELECT q.subject_id, q.topic, a.score, a.day FROM quiz_answers a "
                           "JOIN quiz_questions q ON q.id = a.question_id ORDER BY a.id"):
            out.setdefault((r["subject_id"], r["topic"]), []).append(r)
        return out

    def levels(self) -> dict[tuple[int, str], dict]:
        return {k: recall.level([r["score"] for r in v]) for k, v in self._by_topic().items()}

    def weak(self) -> set[tuple[int, str]]:
        return {k for k, v in self.levels().items() if v["level"] == "weak"}

    def reviews(self, done_rows: list) -> dict[int, list[str]]:
        """Weak topics you've already studied and haven't gone over since you last got them wrong."""
        studied = {(r["subject_id"], r["topic"]) for r in done_rows if r["kind"] == "study"}
        out: dict[int, list[str]] = {}
        answers = self._by_topic()
        for sid, topic in sorted(self.weak() & studied):
            again = max((r["day"] for r in done_rows if (r["subject_id"], r["topic"]) == (sid, planner.REVIEW + topic)), default="")
            if again < answers[(sid, topic)][-1]["day"]:
                out.setdefault(sid, []).append(topic)
        return out

    def replan_if_weak_changed(self) -> None:
        now = sorted([list(k) for k in self.weak()])
        if now != (self.db.get_setting("study_weak", []) or []):
            self.db.set_setting("study_weak", now)
            self.s.replan()

    def due_count(self, subject_id: int | None = None) -> int:
        today = date.today().isoformat()  # an exam that's over has nothing left to ask
        return sum(1 for r in self._all("SELECT q.subject_id FROM quiz_questions q JOIN study_subjects s ON s.id = q.subject_id "
                                        "WHERE q.due <= ? AND s.exam_date >= ?", today, today)
                   if subject_id in (None, r["subject_id"]))
