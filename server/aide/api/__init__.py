"""The Aide 2 web app: API routers, security checks, background sending, and the built React app at "/".

Run: python -m aide  (see aide/__main__.py)
"""
from __future__ import annotations

import asyncio
import logging
import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from ..channels import google
from ..config import Settings
from ..services import Services
from . import approvals, calendar as calendar_routes, food, people, phone, quiz, settings as settings_routes, setup, study, tasks, telegram, voice
from .security import LOCAL_ORIGIN, make_guard

log = logging.getLogger("aide")

# Set here because Windows takes these from the registry, where another program may have changed them.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")
TELEGRAM_SECONDS = 20
NO_CACHE = {"Cache-Control": "no-cache"}  # always check for a newer app after an update


def create_app(settings: Settings | None = None, drafter=None, gmail=None, calendar=None) -> FastAPI:
    settings = settings or Settings.from_env()
    services = Services(settings, drafter=drafter, gmail=gmail, calendar=calendar)
    if settings.google:
        creds = google.load()  # None until you connect Google in Settings
        if creds:
            services.connect_google(creds)
    if settings.telegram:
        services.telegram.resume()

    async def send_loop():
        while True:
            try:
                await asyncio.to_thread(services.process_due)
            except Exception:  # noqa: BLE001
                log.exception("send loop error")
            await asyncio.sleep(0.25)

    async def google_loop():  # always running, so connecting Google in Settings works without a restart
        while True:
            await asyncio.to_thread(services.check_google)
            await asyncio.sleep(settings.gmail_poll_seconds)

    async def telegram_loop():
        while True:
            await asyncio.to_thread(services.check_telegram)
            try:
                await asyncio.to_thread(services.check_reminders, lambda: tasks.build_brief(services)["headline"])
            except Exception:  # noqa: BLE001 - a missed reminder shouldn't stop message checks
                log.exception("Couldn't check reminders.")
            await asyncio.sleep(TELEGRAM_SECONDS)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        running = [asyncio.create_task(send_loop())]
        if settings.gmail_poll_seconds > 0:  # 0 = manual checks only (tests)
            running.append(asyncio.create_task(google_loop()))
            running.append(asyncio.create_task(telegram_loop()))
        log.info("Aide ready. Drafter: %s. Gmail: %s. Undo window: %ss. DB: %s", services.drafter.kind,
                 "connected" if services.gmail is not None else "off", settings.undo_seconds, settings.db_path)
        try:
            yield
        finally:
            for t in running:
                t.cancel()
            await asyncio.to_thread(services.telegram.close)
            services.db.close()

    app = FastAPI(title="Aide", lifespan=lifespan)
    app.state.services = services
    app.middleware("http")(make_guard(settings.cors_origins, services.devices))
    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_origin_regex=LOCAL_ORIGIN.pattern,
                       allow_methods=["*"], allow_headers=["*"])
    for module in (approvals, tasks, study, people, food, voice, settings_routes, setup, phone, calendar_routes, telegram, quiz):
        app.include_router(module.router)

    # The built React app (web/dist). Unknown paths get index.html so the app's own routes work on reload.
    ui = settings.ui_dir
    if (ui / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=ui / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path == "api" or path.startswith("api/"):
                raise HTTPException(404, "Not found")  # an unknown API path is an error, not the app
            f = (ui / path).resolve()
            if path and f.is_file() and f.is_relative_to(ui.resolve()):
                return FileResponse(f, headers=NO_CACHE)
            return FileResponse(ui / "index.html", headers=NO_CACHE)
    else:
        log.warning("App not built yet (%s). In web/: npm run build. Serving the API only.", ui)
    return app
