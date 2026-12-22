"""Study planner, remind-me-later, people notes, search, backup/restore, auto-send, capture."""
import json
import shutil
import time
from datetime import date, datetime, timedelta
import pytest
from aide.core import planner
from aide.config import CONFIG_DIR
from aide.core.drafter import build_user_prompt
JSON_HDR = {"Content-Type": "application/json"}
TODAY = date(2026, 11, 9)
@pytest.fixture(autouse=True)
def temp_config(tmp_path, monkeypatch):
    d = tmp_path / "config"
    shutil.copytree(CONFIG_DIR, d)
    monkeypatch.setenv("AIDE_CONFIG_DIR", str(d))
    return d
def subj(i, name, days, topics, mins=60):
    return {"id": i, "name": name, "exam_date": TODAY + timedelta(days=days), "topics": topics, "minutes_per_topic": mins}
def test_revision_day_before_exam_and_all_topics_fit():
    s, warn = planner.build_plan([subj(1, "DBMS", 4, ["ER", "SQL", "Normalization", "Indexing"])], TODAY, 120, set())
    assert warn == []
    assert [(x["day"], x["topic"]) for x in s if x["kind"] == "revision"] == [(TODAY + timedelta(days=3), "Full revision")]
    assert sorted(x["topic"] for x in s if x["kind"] == "study") == ["ER", "Indexing", "Normalization", "SQL"]
    for d in {x["day"] for x in s}:
        assert sum(x["minutes"] for x in s if x["day"] == d and x["kind"] == "study") <= 120
    assert all(x["day"] < TODAY + timedelta(days=4) for x in s)  # nothing on or after exam day
def test_topics_are_spread_out_not_crammed():
    s, warn = planner.build_plan([subj(1, "DBMS", 4, ["ER", "SQL", "Norm", "Txn", "Index"])], TODAY, 240, set())
    per_day = {}
    for x in s:
        if x["kind"] == "study":
            per_day[x["day"]] = per_day.get(x["day"], 0) + 1
    assert warn == [] and max(per_day.values()) <= 2 and len(per_day) == 3  # 5 topics over 3 study days
def test_nearer_exam_gets_priority_but_later_one_still_progresses():
    s, warn = planner.build_plan([subj(1, "OS", 3, ["a", "b", "c", "d"]), subj(2, "Maths", 10, list("pqrstu"))],
                                 TODAY, 180, set())
    assert warn == []
    first_two_days = [x["subject"] for x in s if x["day"] <= TODAY + timedelta(days=1) and x["kind"] == "study"]
    assert first_two_days.count("OS") >= 3
    assert {x["subject"] for x in s if x["kind"] == "study"} == {"OS", "Maths"}
def test_done_topics_are_not_rescheduled():
    done = {(1, "ER", "study"), (1, "SQL", "study")}
    s, _ = planner.build_plan([subj(1, "DBMS", 3, ["ER", "SQL", "Indexing"])], TODAY, 120, done)
    assert [x["topic"] for x in s if x["kind"] == "study"] == ["Indexing"]
def test_too_much_work_warns_instead_of_dropping():
    s, warn = planner.build_plan([subj(1, "Physics", 2, [f"ch{i}" for i in range(10)])], TODAY, 60, set())
    assert warn and "don't fit" in warn[0] and "Physics" in warn[0]
def test_no_topics_gets_default_parts_and_past_exams_ignored():
    s, _ = planner.build_plan([subj(1, "Chem", 5, []), subj(2, "Old", -1, ["x"])], TODAY, 240, set())
    assert {x["subject"] for x in s} == {"Chem"} and "Chem: part 1" in [x["topic"] for x in s]
