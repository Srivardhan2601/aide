"""The approval queue: incoming messages, drafts, approve / undo / skip / later, and changes to a draft."""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from ..config import CHANNELS
from ..db.store import iso, parse_iso, utcnow
from .deps import Svc, conflict, not_found
from .schemas import Approval

router = APIRouter(prefix="/api")

Status = Literal["pending", "sending", "sent", "rejected"]


class MessageIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    channel: str
    sender: str = Field(alias="from", min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=10_000)


class EditIn(BaseModel):
    draft: str = Field(min_length=1, max_length=10_000)


class RegenerateIn(BaseModel):
    tone: Literal["shorter", "warmer", "formal"]


class ReviseIn(BaseModel):
    instruction: str = Field(min_length=1, max_length=300)


class ApproveIn(BaseModel):
    draft: str | None = Field(default=None, min_length=1, max_length=10_000)


class SnoozeIn(BaseModel):
    until: datetime


def _get(s, approval_id: int):
    r = s.db.get_approval(approval_id)
    if not r:
        raise not_found("Approval not found")
    return r


@router.post("/messages", status_code=201)
def post_message(body: MessageIn, s: Svc) -> Approval:
    channel = body.channel.strip().lower()
    if channel not in CHANNELS:
        raise HTTPException(422, f"Unknown channel '{body.channel}'. Use one of: {', '.join(CHANNELS)}")
    aid = s.ingest(channel, body.sender.strip(), body.text.strip())
    return s.aj(s.db.get_approval(aid))


@router.get("/approvals")
def list_approvals(s: Svc, status: Status | None = Query(default=None)):
    return [s.aj(r) for r in s.db.list_approvals(status)]


@router.get("/approvals/snoozed")  # before /approvals/{id}, so "snoozed" isn't read as an id
def list_snoozed(s: Svc) -> list[Approval]:
    return [s.aj(r) for r in s.db.snoozed()]


@router.get("/approvals/{approval_id}")
def get_approval(approval_id: int, s: Svc) -> Approval:
    return s.aj(_get(s, approval_id))


@router.patch("/approvals/{approval_id}")
def edit_approval(approval_id: int, body: EditIn, s: Svc) -> Approval:
    r = _get(s, approval_id)
    if not s.db.update_approval(approval_id, where_status=("pending",), draft=body.draft):
        raise conflict(r, "edit")
    return s.aj(s.db.get_approval(approval_id))


@router.post("/approvals/{approval_id}/reject")
def reject(approval_id: int, s: Svc) -> Approval:
    r = _get(s, approval_id)
    if not s.db.update_approval(approval_id, where_status=("pending",), status="rejected", send_at=None):
        raise conflict(r, "reject")
    s.db.bump_stat("rejected")
    return s.aj(s.db.get_approval(approval_id))


def _redraft(s, r, **kw):
    return s.drafter.draft(channel=r["channel"], sender=r["sender"], text=r["original"], previous_draft=r["draft"],
                           history=s.db.conversation(r["channel"], r["sender"], before_message_id=r["message_id"]),
                           about=s.notes_for(r["sender"]), **kw)


@router.post("/approvals/{approval_id}/regenerate")
def regenerate(approval_id: int, body: RegenerateIn, s: Svc) -> Approval:
    r = _get(s, approval_id)
    if r["status"] != "pending":
        raise conflict(r, "regenerate")
    d = _redraft(s, r, tone=body.tone)
    if not s.db.update_approval(approval_id, where_status=("pending",), draft=d.draft, ai_draft=d.draft,
                                tone=body.tone, confidence=d.confidence, bucket=d.bucket, reason=d.reason):
        raise conflict(s.db.get_approval(approval_id), "regenerate")
    return s.aj(s.db.get_approval(approval_id))


@router.post("/approvals/{approval_id}/revise")
def revise(approval_id: int, body: ReviseIn, s: Svc) -> Approval:
    """Change the draft the way you asked, typed or spoken: "make it shorter", "say I'll send it tonight".
    The same safety checks apply as for any draft."""
    r = _get(s, approval_id)
    if r["status"] != "pending":
        raise conflict(r, "change")
    d = _redraft(s, r, instruction=body.instruction)
    if not s.db.update_approval(approval_id, where_status=("pending",), draft=d.draft, ai_draft=d.draft,
                                confidence=d.confidence, bucket=d.bucket, reason=d.reason):
        raise conflict(s.db.get_approval(approval_id), "change")
    return s.aj(s.db.get_approval(approval_id))


@router.post("/approvals/{approval_id}/approve")
def approve(approval_id: int, s: Svc, body: ApproveIn | None = None) -> Approval:
    r = _get(s, approval_id)
    fields = {"status": "sending", "send_at": iso(utcnow() + timedelta(seconds=s.settings.undo_seconds))}
    if body and body.draft:
        fields["draft"] = body.draft
    if not s.db.update_approval(approval_id, where_status=("pending",), **fields):
        raise conflict(r, "approve")
    return s.aj(s.db.get_approval(approval_id))


@router.post("/approvals/{approval_id}/undo")
def undo(approval_id: int, s: Svc) -> Approval:
    r = _get(s, approval_id)
    if r["status"] != "sending" or not r["send_at"] or parse_iso(r["send_at"]) <= utcnow():
        raise HTTPException(409, "The undo window has closed" if r["status"] in ("sending", "sent")
                            else f"Can't undo: this reply is {r['status']}")
    # Conditional on the same send_at, so we can't undo something the sender already claimed.
    with s.db.lock:
        cur = s.db.conn.execute(
            "UPDATE approvals SET status = 'pending', send_at = NULL, auto_sent = 0, updated_at = ? "
            "WHERE id = ? AND status = 'sending' AND send_at = ?",
            (iso(utcnow()), approval_id, r["send_at"]),
        )
        s.db.conn.commit()
    if cur.rowcount != 1:
        raise HTTPException(409, "The undo window has closed")
    return s.aj(s.db.get_approval(approval_id))


@router.post("/approvals/{approval_id}/snooze")
def snooze(approval_id: int, body: SnoozeIn, s: Svc) -> Approval:
    r = _get(s, approval_id)
    until = body.until if body.until.tzinfo else body.until.astimezone()
    if until <= utcnow():
        raise HTTPException(422, "Pick a time in the future")
    if not s.db.update_approval(approval_id, where_status=("pending",), snooze_until=iso(until)):
        raise conflict(r, "snooze")
    return s.aj(s.db.get_approval(approval_id))


@router.post("/approvals/{approval_id}/unsnooze")
def unsnooze(approval_id: int, s: Svc) -> Approval:
    r = _get(s, approval_id)
    if not s.db.update_approval(approval_id, where_status=("pending",), snooze_until=None):
        raise conflict(r, "bring back")
    return s.aj(s.db.get_approval(approval_id))
