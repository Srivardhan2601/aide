"""Telegram: only chosen people, one draft per burst, never sent twice or after you've answered. No real Telegram."""
import asyncio
import inspect
import json
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from telethon import TelegramClient, errors
from telethon.tl import types
from telethon.tl.custom import Dialog

from aide.api import create_app
from aide.channels import google
from aide.channels import telegram as tg
from aide.config import Settings
from aide.core.drafter import MockDrafter

RIYA, ARJUN = 101, 102


class FakeClient:
    """Telegram's side, in memory, handing back Telethon's own types."""

    def __init__(self):
        self.users, self.msgs, self.read, self.sent, self.fail = {}, {}, {}, [], None
        self.next_id, self.password, self.logged_out = 1, None, False
        self.session = SimpleNamespace(save=lambda: "SESSION-SECRET")
        self.up = False

    def person(self, id_, name, **kw):
        self.users[id_] = types.User(id=id_, access_hash=id_ * 7, first_name=name, **kw)
        self.msgs.setdefault(id_, [])
        return id_

    def say(self, chat, text, out=False, age=120, media=None):
        m = types.Message(id=self.next_id, peer_id=types.PeerUser(chat), message=text, out=out, media=media,
                          date=datetime.now(timezone.utc) - timedelta(seconds=age))
        self.next_id += 1
        self.msgs[chat].append(m)
        return m.id

    async def connect(self):
        if self.fail:
            raise self.fail
        self.up = True

    async def disconnect(self):
        self.up = False

    def is_connected(self):
        return self.up

    async def get_dialogs(self, limit=None, *, archived=None):
        if self.fail:
            raise self.fail
        return [Dialog(None, types.Dialog(
            peer=types.PeerUser(i), top_message=ms[-1].id if ms else 0, read_inbox_max_id=self.read.get(i, 0),
            read_outbox_max_id=0, unread_count=0, unread_mentions_count=0, unread_reactions_count=0,
            unread_poll_votes_count=0, notify_settings=types.PeerNotifySettings()),
            {i: self.users[i]}, ms[-1] if ms else None) for i, ms in self.msgs.items()]

    async def get_messages(self, entity, limit=None, *, min_id=0, max_id=0):
        assert isinstance(entity, types.InputPeerUser) and entity.access_hash == entity.user_id * 7
        return [m for m in reversed(self.msgs[entity.user_id]) if m.id > min_id and (not max_id or m.id < max_id)][:limit]

    async def send_message(self, entity, message, *, parse_mode=(), link_preview=True):
        assert parse_mode is None and link_preview is False
        self.sent.append((entity.user_id, message))
        id_ = self.say(entity.user_id, message, out=True, age=0)
        if self.fail:
            raise self.fail
        return SimpleNamespace(id=id_)

    async def log_out(self):
        self.logged_out = True

    # signing in
    async def qr_login(self):
        client = self

        class QR:
            url, n = "tg://login?token=one", 0

            async def wait(self):
                self.n += 1
                if self.n == 1:
                    await asyncio.sleep(0.05)
                    raise asyncio.TimeoutError  # the first code runs out
                await client.scanned.wait()
                if client.password:
                    raise errors.SessionPasswordNeededError(None)

            async def recreate(self):
                self.url = "tg://login?token=two"
        self.scanned = asyncio.Event()
        return QR()

    async def sign_in(self, *, password):
        if password != self.password:
            raise errors.PasswordHashInvalidError(None)


def test_the_stand_in_matches_the_real_library():
    for name in ("connect", "disconnect", "is_connected", "get_dialogs", "get_messages", "send_message", "log_out",
                 "qr_login", "sign_in"):
        real = inspect.signature(getattr(TelegramClient, name)).parameters
        takes_any = any(p.kind is p.VAR_KEYWORD for p in real.values())
        for p in inspect.signature(getattr(FakeClient, name)).parameters:
            assert takes_any or p in real, (name, p)

    async def build():
        c = tg.make_client({"api_id": 1, "api_hash": "a" * 32})
        assert c.session.save() == "" and not c.is_connected()
    asyncio.run(build())


@pytest.fixture
def secrets(tmp_path, monkeypatch):
    d = tmp_path / "secrets"
    monkeypatch.setattr(google, "SECRETS_DIR", d)
    monkeypatch.setattr(tg, "APP_FILE", d / "telegram_app.json")
    monkeypatch.setattr(tg, "SESSION_FILE", d / "telegram_session.txt")
    return d


@pytest.fixture
def app(tmp_path, secrets, monkeypatch):
    fake = FakeClient()
    monkeypatch.setattr(tg, "make_client", lambda *a, **k: fake)
    a = create_app(Settings(db_path=tmp_path / "t.db", undo_seconds=0.2, gmail_poll_seconds=0, ui_dir=tmp_path / "x"),
                   drafter=MockDrafter())
    with TestClient(a) as c:
        c.tg, c.svc = fake, a.state.services
        yield c


@pytest.fixture
def on(app, secrets):
    """Connected, with Riya switched on and Arjun not."""
    tg.save_app("12345", "a" * 32)
    tg.write_private(tg.SESSION_FILE, "SESSION-SECRET")
    app.svc.telegram.resume()
    app.tg.person(RIYA, "Riya")
    app.tg.person(ARJUN, "Arjun")
    assert app.put(f"/api/telegram/chats/{RIYA}", json={"on": True}).status_code == 200
    return app


def pending(c):
    return c.get("/api/approvals?status=pending").json()


def approve(c, id_):
    c.post(f"/api/approvals/{id_}/approve")
    end = time.monotonic() + 3
    while time.monotonic() < end:
        a = c.get(f"/api/approvals/{id_}").json()
        delivered = id_ in {s["approval_id"] for s in c.get("/api/sent").json()}  # "sent" is set just before trying
        if (a["status"] == "sent" and delivered) or (a["status"] == "pending" and a["reason"].startswith("Not sent")):
            return a
        time.sleep(0.05)
    raise AssertionError(a)


# ----- what it reads -----
def test_only_chosen_chats_are_read(on):
    on.tg.say(ARJUN, "psst, private")
    on.tg.say(RIYA, "you coming to nets?")
    assert on.svc.check_telegram() == 1
    [a] = pending(on)
    assert a["from"] == "Riya" and a["channel"] == "telegram" and a["delivers"] is True
    assert on.svc.check_telegram() == 0  # not twice


def test_login_codes_bots_and_yourself_are_never_offered(on):
    on.tg.person(777000, "Telegram")
    on.tg.person(5, "SomeBot", bot=True)
    on.tg.person(6, "Saved Messages", is_self=True)
    on.tg.person(7, "Gone", deleted=True)
    assert {c["name"] for c in on.get("/api/telegram/chats").json()} == {"Riya", "Arjun"}
    assert on.put("/api/telegram/chats/777000", json={"on": True}).status_code == 404


def test_a_burst_is_one_draft_once_they_pause(on):
    on.tg.say(RIYA, "hey", age=60)
    on.tg.say(RIYA, "u there", age=5)
    assert on.svc.check_telegram() == 0  # still typing
    for m in on.tg.msgs[RIYA]:
        m.date -= timedelta(seconds=60)
    on.svc.check_telegram()
    assert [a["original"] for a in pending(on)] == ["hey\nu there"]


def test_someone_who_never_pauses_still_gets_a_draft(on):
    on.tg.say(RIYA, "so", age=400)
    on.tg.say(RIYA, "and then", age=1)
    assert on.svc.check_telegram() == 1


def test_writing_again_replaces_the_waiting_draft(on):
    on.tg.say(RIYA, "free today?")
    on.svc.check_telegram()
    on.tg.say(RIYA, "or tomorrow")
    on.svc.check_telegram()
    assert [a["original"] for a in pending(on)] == ["free today?\nor tomorrow"]


def test_photos_alone_are_left_to_you(on):
    on.tg.say(RIYA, "", media=types.MessageMediaPhoto())
    assert on.svc.check_telegram() == 0
    on.tg.say(RIYA, "nice one?")
    on.svc.check_telegram()
    assert pending(on)[0]["original"] == "nice one?"


def test_starts_from_what_you_have_not_read(app, secrets):
    tg.save_app("12345", "a" * 32)
    tg.write_private(tg.SESSION_FILE, "x")
    app.svc.telegram.resume()
    app.tg.person(RIYA, "Riya")
    app.tg.read[RIYA] = app.tg.say(RIYA, "ancient history")
    app.tg.say(RIYA, "new one")
    app.put(f"/api/telegram/chats/{RIYA}", json={"on": True})
    app.svc.check_telegram()
    assert pending(app)[0]["original"] == "new one"


def test_two_people_with_one_name_stay_apart(on):
    on.tg.person(103, "Riya", username="riya_k")
    on.put("/api/telegram/chats/103", json={"on": True})
    on.tg.say(103, "hi from the other one")
    on.svc.check_telegram()
    assert pending(on)[0]["from"] == "Riya (riya_k)"
    approve(on, pending(on)[0]["id"])
    assert on.tg.sent[0][0] == 103


# ----- sending -----
def test_nothing_goes_until_approved_then_exactly_that_text(on):
    on.tg.say(RIYA, "thanks!")
    on.svc.check_telegram()
    assert on.tg.sent == []
    a = pending(on)[0]
    on.patch(f"/api/approvals/{a['id']}", json={"draft": "**no** _worries_ http://x.com"})
    assert approve(on, a["id"])["status"] == "sent"
    assert on.tg.sent == [(RIYA, "**no** _worries_ http://x.com")]
    assert on.get("/api/sent").json()[-1]["transport"] == "telegram"
    on.tg.say(RIYA, "one more thing")  # Aide's own message isn't mistaken for you answering
    on.svc.check_telegram()
    assert approve(on, pending(on)[0]["id"])["status"] == "sent"


def test_answering_yourself_withdraws_the_draft(on):
    on.tg.say(RIYA, "you there?")
    on.svc.check_telegram()
    on.tg.say(RIYA, "yes!", out=True)
    on.svc.check_telegram()
    assert pending(on) == [] and on.tg.sent == []


def test_a_draft_cannot_go_after_you_answered(on):
    on.tg.say(RIYA, "you there?")
    on.svc.check_telegram()
    on.tg.say(RIYA, "yes!", out=True)  # not noticed yet
    a = approve(on, pending(on)[0]["id"])
    assert a["status"] == "pending" and "already answered" in a["reason"] and on.tg.sent == []


def test_a_lost_answer_never_sends_twice(on):
    on.tg.say(RIYA, "you there?")
    on.svc.check_telegram()
    id_ = pending(on)[0]["id"]
    on.tg.fail = ConnectionError()
    assert "connection dropped" in approve(on, id_)["reason"]
    on.tg.fail = None
    assert "already answered" in approve(on, id_)["reason"]
    assert len(on.tg.sent) == 1


def test_disconnected_is_never_recorded_as_sent(on):
    on.tg.say(RIYA, "hi")
    on.svc.check_telegram()
    id_ = pending(on)[0]["id"]
    on.post("/api/telegram/disconnect")
    assert "isn't connected" in approve(on, id_)["reason"]
    assert on.get("/api/sent").json() == []


# ----- connecting -----
def wait_for(c, step):
    end = time.monotonic() + 3
    while time.monotonic() < end:
        s = c.get("/api/telegram").json()
        if s["step"] == step:
            return s
        time.sleep(0.02)
    raise AssertionError(s)


@pytest.mark.parametrize("password", [None, "hunter2"])
def test_signing_in_with_the_qr_code(app, secrets, password, caplog):
    app.tg.password = password
    assert app.post("/api/telegram/connect").status_code == 409
    assert app.post("/api/telegram/app", json={"apiId": "x", "apiHash": "y"}).status_code == 422
    app.post("/api/telegram/app", json={"apiId": "12345", "apiHash": "A" * 32})
    app.post("/api/telegram/connect")
    wait_for(app, "qr")
    time.sleep(0.15)
    assert app.svc.telegram.login_url.endswith("two")  # an expired code is replaced
    assert "<svg" in app.get("/api/telegram/qr.svg").text
    app.svc.telegram._loop.call_soon_threadsafe(app.tg.scanned.set)
    if password:
        wait_for(app, "password")
        app.post("/api/telegram/password", json={"password": "wrong"})
        time.sleep(0.1)
        assert "wasn't right" in app.get("/api/telegram").json()["problem"]
        app.post("/api/telegram/password", json={"password": password})
    s = wait_for(app, None)
    assert s["connected"] is True and s["problem"] is None
    assert tg.SESSION_FILE.read_text() == "SESSION-SECRET"
    everything = json.dumps(s) + app.get("/api/backup").text + caplog.text
    assert "SESSION-SECRET" not in everything and "hunter2" not in everything
    app.post("/api/telegram/disconnect")
    assert app.tg.logged_out and not tg.SESSION_FILE.exists()


def test_signed_out_elsewhere_is_shown(on):
    on.tg.fail = errors.AuthKeyUnregisteredError(None)
    on.svc.check_telegram()
    assert "signed Aide out" in on.get("/api/brief").json()["problems"][0]["text"]
    on.tg.fail = ConnectionError()  # just offline
    on.svc.check_telegram()
    assert on.get("/api/brief").json()["problems"] == []


def test_phones_cannot_touch_the_connection(on):
    for method, path in (("GET", ""), ("GET", "/qr.svg"), ("GET", "/chats"), ("POST", "/connect"), ("POST", "/disconnect"),
                         ("POST", "/password"), ("PUT", f"/chats/{ARJUN}")):
        assert on.request(method, "/api/telegram" + path, headers={"X-Forwarded-For": "1"}).status_code == 403


def test_backups_restore_without_reviving_old_chats(on):
    on.tg.say(RIYA, "hi")
    on.svc.check_telegram()
    b = on.get("/api/backup").json()
    assert "telegram_chats" not in json.dumps(b["tables"]["kv"])
    assert on.post("/api/backup/restore", json=b).status_code == 200
    assert on.svc.check_telegram() == 0 and len(pending(on)) == 1
