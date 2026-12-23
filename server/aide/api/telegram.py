"""Connect Telegram and pick which chats Aide helps with. Laptop only."""
from __future__ import annotations

import io

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from ..channels import telegram as tg
from .deps import LaptopOnly, Svc, not_found

router = APIRouter(prefix="/api/telegram", dependencies=[LaptopOnly])


class AppIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    api_id: str = Field(alias="apiId", pattern=r"^[0-9]{4,12}$")
    api_hash: str = Field(alias="apiHash", pattern=r"^[0-9a-fA-F]{32}$")


class PasswordIn(BaseModel):
    password: str = Field(min_length=1, max_length=500, repr=False)


class ChatIn(BaseModel):
    on: bool


def status(s) -> dict:
    t = s.telegram
    return {"app": tg.APP_FILE.is_file(), "connected": t.connected, "step": t.step, "problem": t.problem}


@router.get("")
def get_status(s: Svc):
    return status(s)


@router.post("/app")
def put_app(body: AppIn, s: Svc):
    tg.save_app(body.api_id, body.api_hash)
    return status(s)


@router.post("/connect")
def connect(s: Svc):
    if not tg.APP_FILE.is_file():
        raise HTTPException(409, "Add your app id and hash first")
    s.telegram.start_sign_in()
    return status(s)


@router.get("/qr.svg")
def qr(s: Svc):
    url = s.telegram.login_url
    if not url:
        raise not_found()
    import segno
    out = io.BytesIO()
    segno.make(url, error="m").save(out, kind="svg", scale=6, border=3, dark="#000", light="#fff")
    return Response(out.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "no-store"})


@router.post("/password")
def password(body: PasswordIn, s: Svc):
    if not s.telegram.give_password(body.password):
        raise HTTPException(409, "Telegram isn't asking for a password now")
    return status(s)


@router.post("/disconnect")
def disconnect(s: Svc):
    s.telegram.disconnect()
    return status(s)


def _online(s, work):
    if not s.telegram.connected:
        raise HTTPException(409, "Telegram isn't connected")
    try:
        return work()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, tg.explain(e) or "Couldn't reach Telegram. Check your internet, then try again.") from None


@router.get("/chats")
def chats(s: Svc):
    return _online(s, s.telegram.chats)


@router.put("/chats/{chat_id}")
def choose(chat_id: str, body: ChatIn, s: Svc):
    if not _online(s, lambda: s.telegram.choose(chat_id, body.on)):
        raise not_found("That chat isn't among your recent ones")
    return {"id": chat_id, "on": body.on}
