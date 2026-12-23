"""When to ask a quiz question again, and which topics are weak. Pure logic.

Spaced repetition: each right answer pushes a question further away; a wrong one brings it back tomorrow.
"""
from __future__ import annotations

from datetime import date, timedelta

STEPS = (1, 3, 7, 16, 35)  # days until the next time, after 1, 2, 3... right answers in a row
POINTS = {"right": 1.0, "partly": 0.5, "wrong": 0.0}
WEAK_BELOW, STRONG_FROM = 0.6, 0.85
RECENT = 10


def next_due(scores: list[str], today: date, exam: date) -> date:
    """scores: every answer to this question, oldest first."""
    if not scores or scores[-1] == "wrong":
        due = today + timedelta(days=1)
    elif scores[-1] == "partly":
        due = today + timedelta(days=2)
    else:
        streak = next((i for i, s in enumerate(reversed(scores)) if s != "right"), len(scores))
        due = today + timedelta(days=STEPS[min(streak, len(STEPS)) - 1])
    last_chance = exam - timedelta(days=1)  # everything comes round once more before the exam
    return min(due, last_chance) if last_chance > today else due


def level(scores: list[str]) -> dict:
    """How well you know a topic, from its latest answers (oldest first): {"score", "level", "answers"}."""
    recent = scores[-RECENT:]
    if len(recent) < 2:  # one answer is luck
        return {"score": None, "level": "new", "answers": len(scores)}
    s = sum(POINTS[x] for x in recent) / len(recent)
    name = "weak" if s < WEAK_BELOW else "strong" if s >= STRONG_FROM and len(recent) >= 3 else "ok"
    return {"score": round(s, 2), "level": name, "answers": len(scores)}
