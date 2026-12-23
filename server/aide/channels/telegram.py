"""Telegram: your own one-to-one chats, through Telegram's official API (Telethon) with your own app id.

What Aide touches is deliberately small:
- Only chats you switch on. (Listing chats also returns each one's latest message; the rest are ignored,
  never saved or sent to Claude.) Never groups, channels or bots, and never Telegram's own chat (login codes).
- A burst of messages becomes one draft, once they've stopped typing for a moment.
- If you answer in Telegram yourself, the waiting draft is withdrawn, and it can't be sent afterwards.
- It doesn't mark anything as read, edit or delete.

The saved sign-in gives full access to your Telegram account, so it stays in data/secrets: never in git,
backups or logs. Disconnect signs it out at Telegram too. Telethon is async; it runs on its own thread here.
"""
from __future__ import annotations

import asyncio
import json
import logging
import threading
from dataclasses import dataclass
from datetime import datetime, timezone

from .google import SECRETS_DIR, write_private

log = logging.getLogger("aide.telegram")
logging.getLogger("telethon").setLevel(logging.WARNING)

APP_FILE = SECRETS_DIR / "telegram_app.json"
SESSION_FILE = SECRETS_DIR / "telegram_session.txt"
TELEGRAM_ITSELF = {777000, 42777}  # login codes and service notices
QUIET_SECONDS, LONGEST_WAIT = 40, 300  # wait for a pause, but not forever
SIGN_IN_SECONDS = 300
CALL_SECONDS = 60
MAX_TEXT = 8000
SIGNED_OUT = "Telegram signed Aide out. Connect again to get your chats back."


@dataclass
class Burst:
    """New messages from one person, joined, plus what was said just before."""
    chat_id: int
    access_hash: int
    name: str
    text: str
    last_id: int
    history: list[dict]


def save_app(api_id: str, api_hash: str) -> None:
    write_private(APP_FILE, json.dumps({"api_id": int(api_id), "api_hash": api_hash.lower()}))


def explain(e: BaseException) -> str | None:
    """A Telegram error in plain words, or None if it's just the network."""
    from telethon import errors
    if isinstance(e, errors.ApiIdInvalidError):
        return "Telegram didn't accept the app id and hash. Copy them again from my.telegram.org."
    if isinstance(e, errors.UnauthorizedError):
        return SIGNED_OUT
    if isinstance(e, errors.FloodWaitError):
        return f"Telegram asked Aide to slow down. It will try again in {e.seconds // 60 + 1} minutes."
    if isinstance(e, (errors.ForbiddenError, errors.UserIsBlockedError, errors.InputUserDeactivatedError)):
        return "Telegram doesn't allow a message to this person."
    return None


def make_client(app: dict, session: str = "", updates: bool = False):
    from telethon import TelegramClient
    from telethon.sessions import StringSession
    return TelegramClient(StringSession(session), app["api_id"], app["api_hash"], receive_updates=updates,
                          device_model="Aide", app_version="2", connection_retries=2, flood_sleep_threshold=20)


def peer(chat_id: int, access_hash: int):
    from telethon.tl.types import InputPeerUser
    return InputPeerUser(chat_id, access_hash)


def is_person(d) -> bool:
    e = d.entity
    return bool(d.is_user and e.id not in TELEGRAM_ITSELF
                and not any(getattr(e, k, False) for k in ("bot", "is_self", "deleted", "support")))


class Telegram:
    def __init__(self, db):
        self.db = db
        self.lock = threading.RLock()  # the chat list in the database
        self.connected = False
        self.step: str | None = None   # signing in: "starting", "qr" or "password"
        self.login_url: str | None = None
        self.problem: str | None = None
        self.client = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._password: asyncio.Queue | None = None
        self._task = None

    # ----- its own thread -----
    def _submit(self, coro):
        with self.lock:
            if self._loop is None:
                self._loop = asyncio.new_event_loop()
                threading.Thread(target=self._loop.run_forever, name="telegram", daemon=True).start()
        return asyncio.run_coroutine_threadsafe(coro, self._loop)

    def _call(self, coro, timeout: float = CALL_SECONDS):
        f = self._submit(asyncio.wait_for(coro, timeout))
        return f.result(timeout + 5)

    def close(self) -> None:
        if self._loop and self.client:
            try:
                self._call(self.client.disconnect(), 5)
            except Exception:  # noqa: BLE001 - closing anyway
                pass
        if self._loop:
            self._loop.call_soon_threadsafe(self._loop.stop)

    # ----- signing in -----
    def resume(self) -> None:
        """Use the saved sign-in. Goes online at the first check, so starting offline is fine."""
        self.connected = SESSION_FILE.is_file() and APP_FILE.is_file()

    async def _ready(self):
        if self.client is None:
            self.client = make_client(json.loads(APP_FILE.read_text("utf-8")), SESSION_FILE.read_text("utf-8"))
        if not self.client.is_connected():
            await self.client.connect()
        return self.client

    def start_sign_in(self) -> None:
        with self.lock:
            if self._task and not self._task.done():
                self._task.cancel()
            self.step, self.login_url, self.problem = "starting", None, None
            self._task = self._submit(self._sign_in())

    async def _sign_in(self) -> None:
        from telethon import errors
        self._password = answers = asyncio.Queue()
        client, problem = None, None
        try:
            client = make_client(json.loads(APP_FILE.read_text("utf-8")), updates=True)
            await client.connect()
            async with asyncio.timeout(SIGN_IN_SECONDS):
                try:
                    qr = await client.qr_login()
                    while True:
                        self.login_url, self.step = qr.url, "qr"
                        try:
                            await qr.wait()
                            break
                        except asyncio.TimeoutError:  # each code lasts about 30 seconds
                            await qr.recreate()
                except errors.SessionPasswordNeededError:
                    self.login_url, self.step = None, "password"
                    while True:
                        try:
                            await client.sign_in(password=await answers.get())
                            break
                        except errors.PasswordHashInvalidError:
                            self.problem = "That password wasn't right. Try again."
            write_private(SESSION_FILE, client.session.save())
            old, self.client = self.client, client
            if old:
                await old.disconnect()
            self.connected, client = True, None
        except asyncio.CancelledError:
            raise
        except TimeoutError:
            problem = "The sign-in wasn't finished in time. Please try again."
        except Exception as e:  # noqa: BLE001 - shown on the screen instead
            log.warning("Telegram sign-in didn't finish (%s).", type(e).__name__)
            problem = explain(e) or "Couldn't reach Telegram. Check your internet, then try again."
        finally:
            if client:
                await client.disconnect()
        self.step, self.login_url, self.problem = None, None, problem

    def give_password(self, password: str) -> bool:
        """Telegram's two-step password. Passed straight on; never stored or logged."""
        if self.step != "password" or self._password is None:
            return False
        self.problem = None
        self._loop.call_soon_threadsafe(self._password.put_nowait, password)
        return True

    def disconnect(self) -> None:
        async def leave():
            c = await self._ready()
            await c.log_out()  # ends the session at Telegram, not just here
        with self.lock:
            if self._task and not self._task.done():
                self._task.cancel()
        try:
            if self.connected:
                self._call(leave(), 15)
            self.problem = None
        except Exception as e:  # noqa: BLE001
            log.warning("Couldn't sign out at Telegram (%s).", type(e).__name__)
            self.problem = "Disconnected here, but Telegram couldn't be told. In Telegram: Settings, Devices, end the Aide session."
        self.connected, self.client, self.step, self.login_url = False, None, None, None
        SESSION_FILE.unlink(missing_ok=True)
        self.db.set_setting("telegram_chats", {})

    # ----- which chats -----
    def chosen(self) -> dict[str, dict]:
        return self.db.get_setting("telegram_chats", {}) or {}

    def _update(self, chat_id: int, **fields) -> None:
        with self.lock:
            chats = self.chosen()
            if str(chat_id) in chats:
                chats[str(chat_id)].update(fields)
                self.db.set_setting("telegram_chats", chats)

    async def _dialogs(self) -> list:
        return [d for d in await (await self._ready()).get_dialogs(limit=100, archived=False) if is_person(d)]

    def chats(self) -> list[dict]:
        """Recent one-to-one chats, and whether Aide helps with each."""
        on = self.chosen()
        listed = [{"id": str(d.entity.id), "name": d.name or "No name", "on": str(d.entity.id) in on}
                  for d in self._call(self._dialogs())]
        ids = {c["id"] for c in listed}
        return listed + [{"id": k, "name": c["name"], "on": True} for k, c in on.items() if k not in ids]

    def choose(self, chat_id: str, on: bool) -> bool:
        if not on:
            with self.lock:
                chats = self.chosen()
                chats.pop(chat_id, None)
                self.db.set_setting("telegram_chats", chats)
            return True
        d = next((d for d in self._call(self._dialogs()) if str(d.entity.id) == chat_id), None)
        if d is None:
            return False
        with self.lock:
            chats = self.chosen()
            if chat_id not in chats:
                name = d.name or "No name"
                if name.casefold() in {c["name"].casefold() for c in chats.values()}:  # two Rahuls must never be mixed up
                    name = f"{name} ({getattr(d.entity, 'username', None) or chat_id[-4:]})"
                # Start from what you haven't read yet; older messages are left alone.
                chats[chat_id] = {"name": name, "hash": d.entity.access_hash, "last": d.dialog.read_inbox_max_id, "mine": []}
                self.db.set_setting("telegram_chats", chats)
        return True

    # ----- reading -----
    def fetch(self) -> tuple[list[Burst], dict[int, int]]:
        """(new bursts, {chat you answered yourself: id of your message})."""
        return self._call(self._fetch()) if self.chosen() else ([], {})

    async def _fetch(self):
        client, chosen, bursts, answered = await self._ready(), self.chosen(), [], {}
        now = datetime.now(timezone.utc)
        for d in await self._dialogs():
            c = chosen.get(str(d.entity.id))
            if not c or d.message is None or d.message.id <= c["last"]:
                continue
            who = peer(d.entity.id, d.entity.access_hash)
            msgs = sorted(await client.get_messages(who, limit=30, min_id=c["last"]), key=lambda m: m.id)
            own = [m.id for m in msgs if m.out and m.id not in c["mine"]]
            if own:
                answered[d.entity.id] = own[-1]
            new = [m for m in msgs if not m.out and m.id > (own[-1] if own else 0)]
            texts = [m for m in new if (getattr(m, "message", None) or "").strip()]
            if not texts:  # your own messages, or only photos, voice notes and calls, which Aide can't read
                self._update(d.entity.id, last=d.message.id)
                continue
            waited = (now - texts[0].date).total_seconds()
            if (now - new[-1].date).total_seconds() < QUIET_SECONDS and waited < LONGEST_WAIT:
                continue  # still typing: next time
            before = sorted(await client.get_messages(who, limit=8, max_id=texts[0].id), key=lambda m: m.id)
            history = [{"who": "me" if m.out else "them", "text": m.message, "at": m.date.isoformat()}
                       for m in before if (getattr(m, "message", None) or "").strip()]
            bursts.append(Burst(d.entity.id, d.entity.access_hash, c["name"],
                                "\n".join(m.message.strip() for m in texts)[-MAX_TEXT:], new[-1].id, history))
        return bursts, answered

    def done(self, b: Burst) -> None:
        self._update(b.chat_id, last=b.last_id)

    # ----- sending (only approved replies: called from channels.send_reply) -----
    def send_reply(self, link, text: str) -> str:
        return str(self._call(self._send(link["chat_id"], link["access_hash"], link["last_id"], text)))

    async def _send(self, chat_id: int, access_hash: int, last_id: int, text: str) -> int:
        client, who = await self._ready(), peer(chat_id, access_hash)
        mine = set((self.chosen().get(str(chat_id)) or {}).get("mine", []))
        since = await client.get_messages(who, limit=30, min_id=last_id)
        # Also catches a send that worked but whose answer got lost: it won't go twice.
        if any(m.out and m.id not in mine for m in since):
            raise RuntimeError("You've already answered in Telegram")
        sent = await client.send_message(who, text, parse_mode=None, link_preview=False)  # exactly the text you approved
        self._update(chat_id, mine=[*sorted(mine), sent.id][-30:])
        return sent.id
