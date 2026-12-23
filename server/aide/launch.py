"""Start Aide quietly and open it: what the Start-menu shortcut runs.

    pythonw -m aide.launch               start in the background if needed, then open the app
    pythonw -m aide.launch --no-browser  start only (used when you log in)
    pythonw -m aide.launch --stop        stop the background server

The server's output goes to data/logs/aide.log. Running it twice is safe: if Aide is already up,
it just opens the app.
"""
from __future__ import annotations

import argparse
import http.client
import json
import os
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

from .config import DATA_DIR, Settings

LOG_DIR = DATA_DIR / "logs"
START_TIMEOUT = 40.0


def url(port: int) -> str:
    return f"http://127.0.0.1:{port}"


def health(port: int) -> dict | None:
    """The answer on this port: None if nothing answers, {} if it's something that isn't Aide."""
    try:
        with urllib.request.urlopen(url(port) + "/api/health", timeout=2) as r:
            body = json.loads(r.read())
        return body if isinstance(body, dict) else {}
    except (urllib.error.HTTPError, ValueError, http.client.HTTPException):
        return {}
    except OSError:
        return None


def probe(port: int) -> str:
    """What's on the port: "aide2", "other" (something else, e.g. Aide 1) or "free"."""
    h = health(port)
    return "free" if h is None else "aide2" if h.get("app") == "aide2" else "other"


def tell(message: str) -> None:
    """Show a message: a dialog box on Windows (the launcher has no window), else print it."""
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, message, "Aide", 0x40)  # 0x40 = information icon
    else:
        print(message)


def python_for_background() -> str:
    """pythonw.exe on Windows (no console window), else this Python."""
    exe = Path(sys.executable)
    w = exe.with_name("pythonw.exe")
    return str(w) if sys.platform == "win32" and w.is_file() else str(exe)


def start_server(port: int) -> subprocess.Popen:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    log = LOG_DIR / "aide.log"
    if log.is_file() and log.stat().st_size > 5_000_000:  # keep one old log, so it never grows forever
        log.replace(LOG_DIR / "aide.old.log")
    flags = 0
    if sys.platform == "win32":  # carry on after the launcher exits, with no window
        flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS | subprocess.CREATE_NO_WINDOW
    proc = subprocess.Popen(
        [python_for_background(), "-m", "aide", "--log", str(log)],
        cwd=Path(__file__).resolve().parent.parent, env={**os.environ, "AIDE_PORT": str(port)},
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=flags, start_new_session=sys.platform != "win32",
    )
    return proc


def wait_until_up(port: int, proc: subprocess.Popen, timeout: float = START_TIMEOUT) -> bool:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if probe(port) == "aide2":
            return True
        if proc.poll() is not None:  # it stopped: the log says why
            return False
        time.sleep(0.4)
    return False


def stop(port: int) -> bool:
    """Stop the Aide that's answering now. It reports its own process id; a saved one could belong to
    another program after a restart."""
    h = health(port) or {}
    if h.get("app") != "aide2":
        return False
    os.kill(int(h["pid"]), signal.SIGTERM)  # on Windows this ends the process
    for _ in range(50):
        if probe(port) == "free":
            return True
        time.sleep(0.2)
    return False


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Start Aide in the background and open it.")
    ap.add_argument("--no-browser", action="store_true", help="start only, don't open the app")
    ap.add_argument("--stop", action="store_true", help="stop the background server")
    args = ap.parse_args(argv)
    port = Settings.from_env().port

    if args.stop:
        if stop(port):
            if not args.no_browser:
                tell("Aide has stopped.")
            return 0
        tell("Aide isn't running.")
        return 1

    state = probe(port)
    if state == "other":
        tell(f"Something else is using port {port}, so Aide 2 can't start.\n\n"
             "If Aide 1 is running, close its window and try again.")
        return 1
    if state == "free":
        proc = start_server(port)
        if not wait_until_up(port, proc):
            tell(f"Aide didn't start. The reason is at the end of this file:\n{LOG_DIR / 'aide.log'}")
            return 1
    if not args.no_browser:
        webbrowser.open(url(port))
    return 0


if __name__ == "__main__":
    sys.exit(main())
