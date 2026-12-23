"""Shared bits for the routers: the Services object and small HTTP helpers."""
from __future__ import annotations

from typing import Annotated

from fastapi import Depends, HTTPException, Request

from ..services import Services


def get_services(request: Request) -> Services:
    return request.app.state.services


Svc = Annotated[Services, Depends(get_services)]


def laptop_only(request: Request) -> None:
    """Backups, auto-send and pairing are only for the laptop running Aide, never a phone (see security.py)."""
    if getattr(request.state, "remote", True):
        raise HTTPException(403, "Only available on the laptop running Aide")


LaptopOnly = Depends(laptop_only)


def not_found(what: str = "Not found") -> HTTPException:
    return HTTPException(404, what)


def conflict(r, action: str) -> HTTPException:
    return HTTPException(409, f"Can't {action}: this reply is {r['status']}")
