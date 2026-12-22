"""People (notes that shape replies to them) and search across everything."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..db.store import iso, utcnow
from .deps import Svc

router = APIRouter(prefix="/api")


class PersonIn(BaseModel):
    notes: str = Field(default="", max_length=1000)


@router.get("/people")
def list_people(s: Svc):
    with s.db.lock:
        rows = s.db.conn.execute(
            """SELECT m.sender AS name, COUNT(*) AS messages, MAX(m.received_at) AS last,
                      GROUP_CONCAT(DISTINCT m.channel) AS channels, COALESCE(p.notes, '') AS notes
               FROM messages m LEFT JOIN people p ON p.name = m.sender
               GROUP BY m.sender COLLATE NOCASE ORDER BY last DESC LIMIT 200""").fetchall()
        extra = s.db.conn.execute(
            "SELECT name, notes FROM people WHERE name NOT IN (SELECT sender FROM messages) AND notes != ''").fetchall()
    out = [{"name": r["name"], "messages": r["messages"], "last": r["last"],
            "channels": sorted(set((r["channels"] or "").split(","))), "notes": r["notes"]} for r in rows]
    out += [{"name": r["name"], "messages": 0, "last": None, "channels": [], "notes": r["notes"]} for r in extra]
    return out


@router.put("/people/{name}")
def put_person(name: str, body: PersonIn, s: Svc):
    name = " ".join(name.split())[:200]
    if not name:
        raise HTTPException(422, "Name required")
    notes = body.notes.strip()
    with s.db.lock:
        if notes:
            s.db.conn.execute("""INSERT INTO people (name, notes, updated_at) VALUES (?, ?, ?)
                                 ON CONFLICT(name) DO UPDATE SET notes = excluded.notes, updated_at = excluded.updated_at""",
                              (name, notes, iso(utcnow())))
        else:
            s.db.conn.execute("DELETE FROM people WHERE name = ?", (name,))
        s.db.conn.commit()
    return {"name": name, "notes": notes}


@router.get("/search")
def search(s: Svc, q: str = Query(min_length=2, max_length=100)):
    like = f"%{q.strip()}%"
    with s.db.lock:
        c = s.db.conn
        msgs = c.execute("""SELECT id, channel, sender, original, draft, status, created_at FROM approvals
                            WHERE original LIKE ? OR draft LIKE ? OR sender LIKE ? ORDER BY created_at DESC LIMIT 20""",
                         (like, like, like)).fetchall()
        dls = c.execute("SELECT * FROM deadlines WHERE title LIKE ? OR sender LIKE ? ORDER BY due_date DESC LIMIT 10",
                        (like, like)).fetchall()
        food = c.execute("""SELECT * FROM food_orders WHERE request LIKE ? OR restaurant LIKE ? OR items LIKE ?
                            ORDER BY created_at DESC LIMIT 10""", (like, like, like)).fetchall()
        people = c.execute("SELECT * FROM people WHERE name LIKE ? OR notes LIKE ? LIMIT 10", (like, like)).fetchall()
        study = c.execute("SELECT * FROM study_subjects WHERE name LIKE ? OR topics LIKE ? LIMIT 10", (like, like)).fetchall()
    return {
        "query": q,
        "messages": [{"id": r["id"], "channel": r["channel"], "from": r["sender"], "text": r["original"],
                      "reply": r["draft"], "status": r["status"], "at": r["created_at"]} for r in msgs],
        "deadlines": [{"id": r["id"], "title": r["title"], "kind": r["kind"], "dueDate": r["due_date"],
                       "done": bool(r["done"])} for r in dls],
        "food": [{"id": r["id"], "request": r["request"], "restaurant": r["restaurant"], "status": r["status"],
                  "at": r["created_at"]} for r in food],
        "people": [{"name": r["name"], "notes": r["notes"]} for r in people],
        "study": [{"id": r["id"], "name": r["name"], "examDate": r["exam_date"]} for r in study],
    }
