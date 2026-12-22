"""Who can use Aide: this laptop, and phones you've paired. Nobody else.

Aide listens only on 127.0.0.1. Phones reach it through Tailscale on this laptop, so their requests also
arrive from 127.0.0.1, and "is it local?" can't be answered by the network address. Instead:

- Laptop: addressed to localhost, and not forwarded by anything.
- Remote: everything else. Tailscale always adds its own X-Forwarded-* headers (a phone can't remove
  them) and keeps the address the phone used. Remote requests must use the exact address phone access was
  turned on for, and need a device pass for every /api call except pairing.
- Funnel (Tailscale's public internet mode) is always refused.
- Other websites: a page open in your browser can't make Aide do anything (Origin check), and can't
  point its own name at your laptop (Host check).
"""
from __future__ import annotations

import re

from fastapi import Request
from fastapi.responses import JSONResponse

from ..devices import COOKIE

LOCAL_ORIGIN = re.compile(r"https?://(localhost|127\.0\.0\.1)(:\d+)?")
LOCAL_HOST = re.compile(r"(localhost|127\.0\.0\.1|\[::1\]|testserver)(:\d+)?")  # testserver = the test client
SAFE_METHODS = ("GET", "HEAD", "OPTIONS")
WITHOUT_PASS = {"/api/pair"}


def is_forwarded(headers) -> bool:
    return any(k == "forwarded" or k.startswith(("x-forwarded-", "tailscale-")) for k in headers.keys())


def is_laptop(headers) -> bool:
    return bool(LOCAL_HOST.fullmatch(headers.get("host", "").strip().lower())) and not is_forwarded(headers)


def refuse(status: int, detail: str) -> JSONResponse:
    return JSONResponse({"detail": detail}, status_code=status)


def make_guard(cors_origins: list[str], devices):
    async def guard(request: Request, call_next):
        h = request.headers
        host = h.get("host", "").strip().lower()
        remote = request.state.remote = not is_laptop(h)
        request.state.device = "laptop"
        if remote:
            request.state.device = None
            if "tailscale-funnel-request" in h:
                return refuse(403, "Aide isn't available on the public internet")
            if not devices.host() or host.removesuffix(":443") != devices.host():
                return refuse(403, "Unknown host")
        if request.method not in SAFE_METHODS:
            origin = h.get("origin")
            if origin is not None:
                same = origin.lower() == f"https://{devices.host()}" if remote else (
                    origin.split("://", 1)[-1].lower() == host or origin in cors_origins or LOCAL_ORIGIN.fullmatch(origin))
                if not same:
                    return refuse(403, "Blocked: request from another website")
            elif h.get("sec-fetch-site") == "cross-site":
                return refuse(403, "Blocked: request from another website")
        if remote:
            request.state.device = devices.find(request.cookies.get(COOKIE))
            path = request.scope["path"]  # exactly what the router matches
            if not request.state.device and path.startswith("/api") and path not in WITHOUT_PASS:
                return refuse(401, "pair")
        return await call_next(request)

    return guard
