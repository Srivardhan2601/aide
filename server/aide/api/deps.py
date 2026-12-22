"""Shared bits for the routers: the Services object and small HTTP helpers."""
from __future__ import annotations

from typing import Annotated

from fastapi import Depends, HTTPException, Request

from ..services import Services


def get_services(request: Request) -> Services:
    return request.app.state.services


Svc = Annotated[Services, Depends(get_services)]


def laptop_only(request: Request) -> None:
    """Things like backups and auto-send are only for the computer running Aide, never a phone.
    shortcut: Aide 2 listens only on 127.0.0.1 until phase 3, so every caller is this computer;
    phase 3 (Tailscale) replaces this with a real device check before phones can connect."""
    del request


LaptopOnly = Depends(laptop_only)


def not_found(what: str = "Not found") -> HTTPException:
    return HTTPException(404, what)


def conflict(r, action: str) -> HTTPException:
    return HTTPException(409, f"Can't {action}: this reply is {r['status']}")
