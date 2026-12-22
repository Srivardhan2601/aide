"""Only Aide's own pages can use Aide.

- Host check: Aide answers only to this computer's names and private network addresses, never to a
  website's domain, so a site can't point its own name at your computer (DNS rebinding).
- Origin check: another website open in your browser can't make Aide approve, send, restore a backup
  or change anything. Browsers always send Origin (or Sec-Fetch-Site) on those requests.
"""
from __future__ import annotations

import ipaddress
import re

from fastapi import Request
from fastapi.responses import JSONResponse

LOCAL_ORIGIN = re.compile(r"https?://(localhost|127\.0\.0\.1)(:\d+)?")
NAMED_HOSTS = {"localhost", "testserver"}  # testserver = the test client
SAFE_METHODS = ("GET", "HEAD", "OPTIONS")


def allowed_host(host_header: str) -> bool:
    host = host_header.strip().lower()
    if host.startswith("["):  # [::1]:8000
        host = host[1:].split("]", 1)[0]
    elif host.count(":") == 1:
        host = host.split(":", 1)[0]
    if host in NAMED_HOSTS:
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return ip.is_loopback or (ip.is_private and not ip.is_link_local)


def make_guard(cors_origins: list[str]):
    async def same_site_guard(request: Request, call_next):
        host = request.headers.get("host", "")
        if not allowed_host(host):
            return JSONResponse({"detail": "Unknown host"}, status_code=403)
        if request.method not in SAFE_METHODS:
            origin = request.headers.get("origin")
            if origin is not None:
                same = origin.split("://", 1)[-1].lower() == host.lower()
                if not (same or origin in cors_origins or LOCAL_ORIGIN.fullmatch(origin)):
                    return JSONResponse({"detail": "Blocked: request from another website"}, status_code=403)
            elif request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse({"detail": "Blocked: request from another website"}, status_code=403)
        return await call_next(request)

    return same_site_guard
