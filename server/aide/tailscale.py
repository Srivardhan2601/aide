"""Phone access through Tailscale: a private address for this laptop that only your own devices can open.

`tailscale serve` takes https://<laptop>.<your tailnet>.ts.net and passes it to Aide on 127.0.0.1.
Aide never uses Funnel, which would put it on the public internet (security.py also refuses it).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ENABLE_URL = re.compile(r"https://login\.tailscale\.com/\S+")


class TailscaleError(Exception):
    """Says what went wrong in plain words. `url` is a page to open, if Tailscale gave one."""

    def __init__(self, message: str, url: str | None = None):
        super().__init__(message)
        self.url = url


def exe() -> str | None:
    found = shutil.which("tailscale")
    if found or sys.platform != "win32":
        return found
    p = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Tailscale" / "tailscale.exe"
    return str(p) if p.is_file() else None


def run(*args: str, timeout: float = 15) -> tuple[int | None, str]:
    """(exit code, output). The code is None if it was still waiting after `timeout` and was stopped."""
    program = exe()
    if not program:
        raise TailscaleError("Tailscale isn't installed on this laptop.")
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    try:
        r = subprocess.run([program, *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, timeout=timeout, creationflags=flags, check=False)
        return r.returncode, r.stdout.decode("utf-8", "replace")
    except subprocess.TimeoutExpired as e:
        return None, (e.stdout or b"").decode("utf-8", "replace")
    except OSError as e:
        raise TailscaleError(f"Couldn't run Tailscale ({e}).") from None


def _json(*args: str) -> dict:
    code, out = run(*args)
    try:
        data = json.loads(out[out.index("{"):]) if "{" in out else {}
    except ValueError:
        data = {}
    if code != 0 and not data:
        raise TailscaleError(out.strip()[:300] or "Tailscale isn't answering. Open the Tailscale app and try again.")
    return data


def _handler(serve: dict, host: str) -> dict | None:
    """What Tailscale serves at https://host/ now, or None if that address is unused."""
    web = (serve.get("Web") or {}).get(f"{host}:443")
    if web:
        return (web.get("Handlers") or {}).get("/") or {}
    return {} if "443" in (serve.get("TCP") or {}) else None


def _ours(handler: dict | None, port: int) -> bool:
    return bool(handler) and handler.get("Proxy", "").rstrip("/") in (f"http://127.0.0.1:{port}", f"http://localhost:{port}")


def status(port: int) -> dict:
    """{"state": "missing" | "signed_out" | "off" | "on" | "error", "host", "detail"}"""
    if not exe():
        return {"state": "missing", "host": None, "detail": "Tailscale isn't installed on this laptop."}
    try:
        st = _json("status", "--json")
        if st.get("BackendState") != "Running":
            return {"state": "signed_out", "host": None,
                    "detail": "Tailscale is installed but not connected. Open it and sign in."}
        host = ((st.get("Self") or {}).get("DNSName") or "").rstrip(".").lower()
        if not host:
            return {"state": "error", "host": None,
                    "detail": "This laptop has no Tailscale name. Turn on MagicDNS in the Tailscale admin page."}
        on = _ours(_handler(_json("serve", "status", "--json"), host), port)
    except TailscaleError as e:
        return {"state": "error", "host": None, "detail": str(e)}
    return {"state": "on" if on else "off", "host": host,
            "detail": "Phone access is on." if on else "Tailscale is ready. Phone access is off."}


def turn_on(port: int) -> str:
    """Start serving Aide on your tailnet. Returns the address (host name)."""
    now = status(port)
    if now["state"] == "on":
        return now["host"]
    if now["state"] != "off":
        raise TailscaleError(now["detail"])
    if _handler(_json("serve", "status", "--json"), now["host"]) is not None:
        raise TailscaleError("Tailscale is already sharing something else at this address. Aide left it alone. "
                             "Turn that off first (tailscale serve --https=443 off), then try again.")
    _, out = run("serve", "--bg", "--https=443", f"http://127.0.0.1:{port}")
    # The exit code isn't enough: it's also 0 when Tailscale only printed a page to approve first.
    if status(port)["state"] == "on":
        return now["host"]
    link = ENABLE_URL.search(out)
    if link:
        raise TailscaleError("Tailscale needs your OK once. Open the page, allow HTTPS, then turn this on again.",
                             link.group())
    raise TailscaleError(f"Tailscale didn't turn it on: {out.strip()[:300] or 'no reason given.'}")


def turn_off(port: int) -> None:
    if status(port)["state"] != "on":
        return  # nothing of ours to stop
    run("serve", "--https=443", "off")
    if status(port)["state"] == "on":
        raise TailscaleError("Tailscale didn't turn it off. Try again, or run: tailscale serve --https=443 off")
