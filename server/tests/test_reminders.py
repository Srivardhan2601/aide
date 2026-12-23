"""The morning summary and due-soon alerts: once each, and quiet mode is respected."""
from datetime import datetime, timedelta

import pytest

from aide.config import Settings
from aide.core.drafter import MockDrafter
from aide.db.store import iso, utcnow
from aide.services import Services

DAY = datetime(2026, 12, 23)


@pytest.fixture
def svc(tmp_path, monkeypatch):
    s = Services(Settings(db_path=tmp_path / "r.db"), drafter=MockDrafter())  # no web app: its background check would join in
    s.out = []
    monkeypatch.setattr(s.push, "subs", lambda: [1])
    monkeypatch.setattr(s.push, "send", lambda title, body, **k: s.out.append((title, body)) or 1)
    return s


def check(s, hour, minute=0, day=0):
    return s.check_reminders(lambda: "2 replies need you", DAY + timedelta(days=day, hours=hour, minutes=minute))


def test_one_morning_summary_a_day(svc):
    assert [check(svc, h) for h in (7, 8, 9, 13)] == [0, 1, 0, 0]
    assert check(svc, 14, day=1) == 0  # laptop opened in the afternoon: too late for a morning summary
    assert check(svc, 8, day=2) == 1


def test_a_task_is_flagged_once_an_hour_before(svc):
    i = svc.db.add_deadline(title="Lab record", kind="assignment", due_date="2026-12-23", due_time="17:30")
    svc.db.add_deadline(title="No time", kind="assignment", due_date="2026-12-23", due_time=None)
    assert [check(svc, 16, m) for m in (0, 30, 45)] == [0, 1, 0] and svc.out == [("Lab record", "At 5:30 PM.")]
    svc.db.update_deadline(i, due_time="19:00")
    assert check(svc, 18, 10) == 1
    svc.db.update_deadline(i, due_time="21:00", done=1)
    assert check(svc, 20, 30) == 0


def test_quiet_mode_lets_only_exams_through(svc):
    svc.db.set_setting("quiet", {"until": iso(utcnow() + timedelta(days=9999))})
    svc.db.add_deadline(title="Gym", kind="other", due_date="2026-12-23", due_time="09:30")
    svc.db.add_deadline(title="OS exam", kind="exam", due_date="2026-12-23", due_time="09:45")
    check(svc, 9)
    assert [t for t, _ in svc.out] == ["OS exam"]


def test_nothing_is_marked_sent_without_a_device(client):
    s = client.app_ref.state.services
    assert check(s, 9) == 0 and s.db.get_setting("reminded") is None
