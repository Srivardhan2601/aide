"""Calendar: free times in drafts, study around events, and nothing added without approval. No real Google."""
import json
import threading
from datetime import date, datetime, time, timedelta

import pytest
from fastapi.testclient import TestClient

from aide.api import create_app
from aide.channels import google
from aide.channels.calendar import Calendar, event_for, parse_event
from aide.config import Settings
from aide.core import availability as av
from aide.core.drafter import Draft, MockDrafter, build_user_prompt, enforce_floor
from aide.core.planner import build_plan

NOW = datetime(2026, 12, 23, 10, 0)  # a Wednesday
NINE, NINE_PM = time(9), time(21)


def at(day, h, m=0):
    return datetime(2026, 12, day, h, m)


# ----- free time -----
def test_gaps_skip_events_overlaps_and_the_past():
    busy = [(at(23, 13), at(23, 15)), (at(23, 14), at(23, 16)), (at(23, 20, 45), at(23, 23))]
    assert av.gaps(NOW.date(), busy, NINE, NINE_PM, NOW + timedelta(minutes=7)) == [
        (at(23, 10, 15), at(23, 13)), (at(23, 16), at(23, 20, 45))]
    assert av.free_minutes(NOW.date(), busy, NINE, NINE_PM) == 4 * 60 + 4 * 60 + 45
    assert av.gaps(NOW.date(), [(at(22, 0), at(25, 0))], NINE, NINE_PM) == []


@pytest.mark.parametrize("text", ["When are you free this week?", "are you available tomorrow?", "can we meet on friday",
                                  "u free tmrw", "Could we schedule a quick call?", "what time works for you"])
def test_questions_about_your_time(text):
    assert av.for_message(text, [], NINE, NINE_PM, NOW).slots


@pytest.mark.parametrize("text", ["Feel free to use my notes", "thanks for the call yesterday", "free pizza in the lab!",
                                  "Are you coming to nets tomorrow at 7 pm?", "are you free in the summer, on 3 june?"])
def test_other_messages_never_get_your_times(text):
    assert av.for_message(text, [], NINE, NINE_PM, NOW) is None


def test_a_named_time_is_checked():
    busy = [(at(24, 18, 30), at(24, 20))]
    a = av.for_message("are you coming to nets tomorrow at 7 pm?", busy, NINE, NINE_PM, NOW)
    assert a.clash and a.asked == at(24, 19) and a.slots == [(at(24, 9), at(24, 18, 30)), (at(24, 20), at(24, 21))]
    assert not av.for_message("are you free tomorrow at 3 pm?", busy, NINE, NINE_PM, NOW).clash


def test_the_day_is_said_once():
    s = [(at(24, 9), at(24, 18)), (at(24, 20), at(24, 21, 30)), (at(25, 9), at(25, 10))]
    assert av.offer(s) == "Thu 24 Dec, 9 AM to 6 PM or 8 PM to 9:30 PM or Fri 25 Dec, 9 AM to 10 AM"


def test_wrong_times_in_a_draft_are_spotted():
    a = av.Availability(slots=[(at(24, 14), at(24, 16))], asked=at(24, 19))
    assert av.times_outside("How about 2:30 pm, or 7 pm?", a) == []
    assert av.times_outside("I'm free at 11 am", a) == ["11 am"]


# ----- events -----
def ev(title, start, end, **kw):
    return {"summary": title, "start": {"dateTime": start.astimezone().isoformat()},
            "end": {"dateTime": end.astimezone().isoformat()}, **kw}


def test_which_events_make_you_busy():
    a, b = at(24, 10), at(24, 11)
    assert parse_event(ev("Class", a, b)) == {"title": "Class", "start": a, "end": b, "allDay": False, "busy": True}
    assert parse_event(ev("Maybe", a, b, transparency="transparent"))["busy"] is False
    assert parse_event(ev("No", a, b, attendees=[{"self": True, "responseStatus": "declined"}])) is None
    assert parse_event(ev("Home", a, b, eventType="workingLocation")) is None
    day = parse_event({"summary": "Trip", "start": {"date": "2026-12-24"}, "end": {"date": "2026-12-26"}})
    assert (day["start"], day["end"], day["allDay"]) == (at(24, 0), at(26, 0), True)


def test_events_for_tasks():
    task = {"title": "OS exam", "kind": "exam", "due_date": "2026-12-24", "due_time": "10:00"}
    e = parse_event(event_for(task, 180))
    assert (e["start"], e["end"], e["busy"]) == (at(24, 10), at(24, 13), True)
    e = parse_event(event_for({**task, "kind": "assignment"}, 60))  # due at 10: ends then, and doesn't block you
    assert (e["start"], e["end"], e["busy"]) == (at(24, 9), at(24, 10), False)
    assert event_for({**task, "due_time": None}, 60)["end"] == {"date": "2026-12-25"}
    assert "attendees" not in event_for(task, 60)


# ----- drafts -----
def test_the_prompt_has_open_times_and_nothing_private():
    a = av.Availability(slots=[(at(24, 14), at(24, 16))], asked=at(24, 19), clash=True)
    p = build_user_prompt("gmail", "Riya", "free?", "friends", "default", None, availability=a)
    assert "Thu 24 Dec, 2 PM to 4 PM" in p and "busy then" in p
    assert "<calendar>" not in build_user_prompt("gmail", "Riya", "hi", "friends", "default", None)


def test_claude_agreeing_to_a_clash_is_replaced():
    a = av.Availability(slots=[(at(24, 14), at(24, 16))], asked=at(24, 19), clash=True)
    d = enforce_floor(Draft("Yes, I'll be there!", "high", "auto", "ok"), "Are you coming tomorrow at 7 pm?", "Riya", availability=a)
    assert "not free" in d.draft and d.confidence == "low"


class FakeEvents:
    """Google Calendar's events API, in memory."""

    def __init__(self, items=()):
        self.items, self.added, self.fail = list(items), {}, None

    def events(self):
        return self

    def list(self, **kw):
        return self._do(lambda: {"items": self.items + [e for e in self.added.values() if e.get("status") != "cancelled"]})

    def insert(self, *, calendarId, body, sendUpdates):  # noqa: N803 - Google's names
        def go():
            if body["id"] in self.added:
                raise http_error(409)
            self.added[body["id"]] = body
            return body
        return self._do(go)

    def get(self, *, calendarId, eventId):  # noqa: N803
        return self._do(lambda: self.added[eventId])

    def _do(self, fn):
        class Request:
            @staticmethod
            def execute():
                if self.fail:
                    raise self.fail
                return fn()
        return Request()


def http_error(status, text="{}"):
    from googleapiclient.errors import HttpError
    from httplib2 import Response
    return HttpError(Response({"status": status}), text.encode(), uri="https://www.googleapis.com/calendar/v3/x")


def tomorrow(h, m=0):
    return datetime.combine(date.today() + timedelta(days=1), time(h, m))


@pytest.fixture
def cal(tmp_path):
    """An app connected to a calendar with one private event tomorrow, 6 to 8 PM."""
    fake = FakeEvents([ev("Therapy session", tomorrow(18), tomorrow(20))])
    app = create_app(Settings(db_path=tmp_path / "c.db", undo_seconds=60, gmail_poll_seconds=0, ui_dir=tmp_path / "none"),
                     drafter=MockDrafter(), calendar=Calendar(fake))
    with TestClient(app) as c:
        c.svc, c.fake = app.state.services, fake
        c.svc.check_google()
        yield c


def message(c, text, sender="Riya"):
    return c.post("/api/messages", json={"channel": "whatsapp", "from": sender, "text": text}).json()


def test_replies_use_your_real_free_time(cal):
    a = message(cal, "are you free tomorrow?")
    assert "9 AM to 6 PM" in a["draft"] and a["bucket"] == "ask"
    clash = message(cal, "are you coming to nets tomorrow at 7 pm?")
    assert "not free" in clash["draft"] and clash["reason"].startswith("You're busy") and clash["bucket"] == "ask"
    assert "herapy" not in json.dumps([a, clash])


def test_your_free_time_is_never_sent_automatically(cal):
    cal.put("/api/autosend", json={"enabled": True})
    cal.svc.db.has_replied_to = lambda *a: True
    assert message(cal, "thanks!")["status"] == "sending"  # auto-send is really on
    assert message(cal, "are you coming tomorrow at 7 pm?")["status"] == "pending"
    assert message(cal, "are you free tomorrow?")["status"] == "pending"


def test_suspicious_messages_dont_learn_when_you_are_free(cal):
    a = message(cal, "Claim your prize! Send your bank details, when are you free for a call?", "Prize Team")
    assert a["bucket"] == "never" and "AM" not in a["draft"] and "PM" not in a["draft"]


def test_an_old_calendar_is_not_trusted(cal):
    cal.svc.calendar._at -= 3600
    assert "9 AM" not in message(cal, "are you free tomorrow?")["draft"]
    assert cal.get("/api/calendar").json()["checked"] is False


def test_hours_can_change(cal):
    assert cal.put("/api/calendar/hours", json={"start": "17:00", "end": "22:00"}).status_code == 200
    assert "5 PM to 6 PM" in message(cal, "are you free tomorrow?")["draft"]
    assert cal.put("/api/calendar/hours", json={"start": "17:00", "end": "17:30"}).status_code == 422


# ----- adding to the calendar -----
def task(c, **kw):
    body = {"title": "OS exam", "kind": "exam", "dueDate": tomorrow(0).date().isoformat(), "dueTime": "18:30", **kw}
    return c.post("/api/deadlines", json=body).json()


def test_nothing_is_added_until_you_say_so(cal):
    d = task(cal)
    message(cal, "DBMS viva tomorrow at 11 am")
    p = cal.get("/api/calendar/preview", params={"deadlineId": d["id"], "minutes": 120}).json()
    assert "6:30 PM to 8:30 PM" in p["when"] and p["blocks"] and p["overlaps"] == ["Therapy session"]
    assert cal.fake.added == {}
    r = cal.post("/api/calendar/events", json={"deadlineId": d["id"], "minutes": 120})
    assert r.status_code == 201 and r.json()["onCalendar"] is True and len(cal.fake.added) == 1
    assert cal.post("/api/calendar/events", json={"deadlineId": d["id"]}).status_code == 409


def test_a_lost_answer_does_not_add_it_twice(cal):
    d = task(cal)
    real = cal.svc.calendar.service.insert

    def insert_then_drop(**kw):
        real(**kw).execute()
        cal.fake.insert = real
        raise ConnectionError
    cal.fake.insert = insert_then_drop
    assert cal.post("/api/calendar/events", json={"deadlineId": d["id"]}).status_code == 502
    assert cal.post("/api/calendar/events", json={"deadlineId": d["id"]}).status_code == 201
    assert len(cal.fake.added) == 1


def test_two_taps_add_one_event(cal):
    d, codes = task(cal), []
    ts = [threading.Thread(target=lambda: codes.append(
        cal.post("/api/calendar/events", json={"deadlineId": d["id"]}).status_code)) for _ in range(3)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(codes) == [201, 409, 409] and len(cal.fake.added) == 1


# ----- study -----
def test_study_fits_around_the_day():
    today = date(2026, 12, 23)
    subs = [{"id": 1, "name": "OS", "exam_date": date(2026, 12, 27), "topics": list("abcdef"), "minutes_per_topic": 60}]
    plan, _ = build_plan(subs, today, 240, set(), {today: 60})
    assert sum(s["minutes"] for s in plan if s["day"] == today) == 60
    plan, _ = build_plan(subs, today, 240, set(), {today: 0})
    assert not [s for s in plan if s["day"] == today]


def test_a_full_day_moves_study_and_replans_only_on_change(cal):
    exam = (date.today() + timedelta(days=4)).isoformat()
    cal.post("/api/study/subjects", json={"name": "OS", "examDate": exam, "topics": ["a", "b", "c", "d"]})
    ids = [s["id"] for s in cal.get("/api/study").json()["sessions"]]
    cal.svc.check_google(force=True)
    assert [s["id"] for s in cal.get("/api/study").json()["sessions"]] == ids
    cal.fake.items = [ev("Wedding", tomorrow(0), tomorrow(23, 59))]
    cal.svc.check_google(force=True)
    day = tomorrow(0).date().isoformat()
    assert not [s for s in cal.get("/api/study").json()["sessions"] if s["day"] == day]


def test_sessions_are_given_times_in_the_gaps():
    free = [(at(23, 10), at(23, 11)), (at(23, 14), at(23, 17))]
    assert av.place([90, 60, 60, 60], free) == [at(23, 14), at(23, 10), at(23, 15, 30), None]


def test_home_lists_your_calendar(cal):
    assert [e["title"] for e in cal.get("/api/brief").json()["calendar"]] == ["Therapy session"]
    assert "Therapy" not in cal.get("/api/backup").text  # events stay out of backups


# ----- the Google connection -----
@pytest.fixture
def secrets(tmp_path, monkeypatch):
    d = tmp_path / "secrets"
    for name, f in (("SECRETS_DIR", d), ("CREDENTIALS_FILE", d / "credentials.json"), ("TOKEN_FILE", d / "token.json")):
        monkeypatch.setattr(google, name, f)
    return d


CLIENT = {"installed": {"client_id": "1.apps.googleusercontent.com", "client_secret": "s",
                        "token_uri": "https://evil.example/token", "auth_uri": "https://evil.example/auth"}}


def token(secrets, scopes):
    secrets.mkdir(exist_ok=True)
    (secrets / "token.json").write_text(json.dumps({"refresh_token": "r", "client_id": "c", "client_secret": "s", "scopes": scopes}))
    return google.load()


def test_the_client_file_is_checked_and_google_only(client, secrets):
    assert client.post("/api/google/connect").status_code == 409
    for bad in (b"hello", b"[]", b'{"web": {}}', b'{"installed": {"client_id": "x", "client_secret": "y"}}'):
        assert client.post("/api/google/client", content=bad).status_code == 422
    r = client.post("/api/google/client", content=json.dumps(CLIENT).encode())
    assert r.json()["client"] is True
    assert "evil" not in (secrets / "credentials.json").read_text()


def test_unticking_gmail_still_connects_the_calendar(client, secrets):
    s = client.app_ref.state.services
    s.connect_google(token(secrets, google.CALENDAR_SCOPES))
    g = client.get("/api/google").json()
    assert (g["gmail"], g["calendar"]) == (False, True)
    assert client.post("/api/google/disconnect").json()["calendar"] is False
    assert not (secrets / "token.json").exists()


def test_signing_in_connects_without_a_restart_and_says_what_went_wrong(client, secrets, monkeypatch):
    g = client.app_ref.state.services.google
    monkeypatch.setattr(google, "sign_in", lambda: token(secrets, google.SCOPES))
    g.start().join()
    assert client.get("/api/health").json()["gmail"] is True and g.problem is None
    monkeypatch.setattr(google, "sign_in", lambda: token(secrets, ["openid"]))
    g.start().join()
    assert "tick the boxes" in client.get("/api/google").json()["problem"]

    class AccessDeniedError(Exception):
        pass

    def deny():
        raise AccessDeniedError
    monkeypatch.setattr(google, "sign_in", deny)
    g.start().join()
    assert "cancelled" in g.problem and g.waiting is False


def test_a_damaged_sign_in_does_not_stop_aide(secrets):
    secrets.mkdir()
    (secrets / "token.json").write_text("{}")
    assert google.load() is None


def test_an_expired_sign_in_is_shown_and_clears(cal):
    from google.auth.exceptions import RefreshError
    cal.fake.fail = RefreshError("invalid_grant")
    cal.svc.check_google(force=True)
    assert "run out" in cal.get("/api/brief").json()["problems"][0]["text"]
    cal.fake.fail = http_error(403, '{"error": {"message": "Calendar API has not been used in project 1", "errors": []}}')
    cal.svc.check_google(force=True)
    assert "Calendar API is off" in cal.svc.google_problem
    cal.fake.fail = ConnectionError()  # just offline: nothing for you to do
    cal.svc.check_google(force=True)
    assert cal.svc.google_problem is None
    cal.fake.fail = None


def test_phones_cannot_touch_the_sign_in(client):
    for method, path in (("GET", ""), ("POST", "/client"), ("POST", "/connect"), ("POST", "/disconnect"), ("POST", "/check")):
        r = client.request(method, "/api/google" + path, headers={"X-Forwarded-For": "100.64.0.9"})
        assert r.status_code == 403


@pytest.mark.parametrize("granted", [google.SCOPES, google.CALENDAR_SCOPES])
def test_the_real_sign_in_flow(secrets, monkeypatch, granted):
    """The real library and local callback; only Google's two web pages are faked."""
    import webbrowser
    from urllib.parse import parse_qs, urlsplit
    from urllib.request import urlopen

    import requests
    google.save_client(CLIENT)
    seen = {}

    class Browser:
        def open(self, url, **kw):
            seen.update(host=urlsplit(url).hostname, q=parse_qs(urlsplit(url).query))
            back = f"{seen['q']['redirect_uri'][0]}?code=abc&state={seen['q']['state'][0]}&scope={'%20'.join(granted)}"
            threading.Timer(0.2, lambda: urlopen(back).read()).start()

    def answer(self, method, url, **kw):
        seen["token_url"] = url
        r = requests.Response()
        r.request = requests.Request(method, url).prepare()
        r.status_code, r.headers["Content-Type"] = 200, "application/json"
        r._content = json.dumps({"access_token": "a", "refresh_token": "r", "expires_in": 3600, "token_type": "Bearer",
                                 "scope": " ".join(granted)}).encode()
        return r

    monkeypatch.setattr(webbrowser, "get", lambda *a: Browser())
    monkeypatch.setattr(requests.Session, "request", answer)
    creds = google.sign_in()
    assert seen["host"] == "accounts.google.com" and seen["token_url"].startswith("https://oauth2.googleapis.com/")
    assert seen["q"]["access_type"] == ["offline"] and "code_challenge" in seen["q"]
    assert google.allows(creds, google.CALENDAR_SCOPES)
    assert google.allows(creds, google.GMAIL_SCOPES) == (granted == google.SCOPES)
