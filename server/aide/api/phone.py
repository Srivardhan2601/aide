"""Phone access (turn it on, pair, remove) and notifications."""
from __future__ import annotations

import io

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .. import tailscale
from ..devices import COOKIE, PASS_DAYS, device_name
from ..push import allowed_endpoint
from .deps import LaptopOnly, Svc, not_found
from .schemas import PairingCode, PhoneAccess

router = APIRouter(prefix="/api")


class PairIn(BaseModel):
    pin: str = Field(pattern=r"^[0-9]{6}$")


class KeysIn(BaseModel):
    p256dh: str = Field(min_length=20, max_length=200)
    auth: str = Field(min_length=8, max_length=100)


class SubscriptionIn(BaseModel):
    endpoint: str = Field(max_length=2000)
    keys: KeysIn


class EndpointIn(BaseModel):
    endpoint: str = Field(max_length=2000)


# ----- on the laptop ---------------------------------------------------------------
def phone_json(s) -> dict:
    t = tailscale.status(s.settings.port)
    if t["state"] == "on" and s.devices.host() != t["host"]:  # shared outside Aide, or the laptop was renamed
        t = {**t, "state": "off", "detail": "Phone access needs turning on again (the address changed)."}
    return {**t, "url": f"https://{t['host']}" if t["state"] == "on" else None, "devices": s.devices.list()}


@router.get("/phone", dependencies=[LaptopOnly])
def phone(s: Svc) -> PhoneAccess:
    return phone_json(s)


@router.post("/phone/on", dependencies=[LaptopOnly])
def phone_on(s: Svc) -> PhoneAccess:
    try:
        s.devices.set_host(tailscale.turn_on(s.settings.port))
    except tailscale.TailscaleError as e:
        return {**phone_json(s), "problem": str(e), "problemUrl": e.url}
    return phone_json(s)


@router.post("/phone/off", dependencies=[LaptopOnly])
def phone_off(s: Svc) -> PhoneAccess:
    s.devices.set_host(None)  # first: phones are refused from here on, even if Tailscale is slow to stop
    try:
        tailscale.turn_off(s.settings.port)
    except tailscale.TailscaleError as e:
        return {**phone_json(s), "problem": str(e), "problemUrl": None}
    return phone_json(s)


@router.post("/phone/code", dependencies=[LaptopOnly])
def phone_code(s: Svc) -> PairingCode:
    if not s.devices.host():
        raise HTTPException(409, "Turn phone access on first")
    return s.devices.new_code()


@router.delete("/phone/devices/{device_id}", status_code=204, dependencies=[LaptopOnly])
def remove_device(device_id: str, s: Svc):
    if not s.devices.remove(device_id):
        raise not_found()
    s.push.unsubscribe(device=device_id)


@router.get("/phone/qr.svg", dependencies=[LaptopOnly])
def qr(s: Svc):
    host = s.devices.host()
    if not host:
        raise not_found()
    import segno
    out = io.BytesIO()
    segno.make(f"https://{host}", error="m").save(out, kind="svg", scale=6, border=3, dark="#000", light="#fff")
    return Response(out.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "no-store"})


# ----- on the phone, before it has a pass (security.py lets only this one through) -------------
@router.post("/pair")
def pair(body: PairIn, request: Request, response: Response, s: Svc):
    if not request.state.remote:
        raise HTTPException(409, "This is the laptop running Aide: it doesn't need pairing")
    wait = s.devices.locked_for()
    if wait:
        raise HTTPException(429, f"Too many wrong codes. Try again in {wait // 60 + 1} minutes.")
    token = s.devices.pair(body.pin, device_name(request.headers.get("user-agent", "")))
    if not token:
        raise HTTPException(403, "That code didn't work. Get a new one on your laptop: Settings, then Phone.")
    response.set_cookie(COOKIE, token, max_age=PASS_DAYS * 86400, path="/", secure=True, httponly=True, samesite="strict")
    return {"paired": True}


# ----- notifications (any device with access) ----------------------------------------
@router.get("/push")
def push_key(s: Svc):
    return {"publicKey": s.push.public_key()}


@router.post("/push/subscribe", status_code=204)
def subscribe(body: SubscriptionIn, request: Request, s: Svc):
    if not allowed_endpoint(body.endpoint):
        raise HTTPException(422, "This browser's notification service isn't supported")
    s.push.subscribe(request.state.device, body.model_dump())


@router.post("/push/unsubscribe", status_code=204)
def unsubscribe(body: EndpointIn, s: Svc):
    s.push.unsubscribe(endpoint=body.endpoint)


@router.post("/push/test")
def push_test(request: Request, s: Svc):
    n = s.push.send("Aide", "Notifications are working.", route="settings", device=request.state.device)
    if not n:
        raise HTTPException(502, "The notification couldn't be sent. Check the laptop's internet, then try again.")
    return {"sent": n}
