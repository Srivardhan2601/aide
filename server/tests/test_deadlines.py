"""Deadline finder, the Deadlines API, the daily brief and quiet mode."""
from datetime import date, datetime, timedelta
import pytest
from aide.core.deadlines import extract
NOW = datetime(2026, 11, 4, 10, 0)
def one(text):
    found = extract(text, NOW)
    return (found[0]["kind"], found[0]["due_date"], found[0]["due_time"]) if found else None
@pytest.mark.parametrize("text,expected", [
    ("Can you get the report done by Monday?", ("assignment", "2026-11-09", None)),
    ("Please confirm you'll attend Friday's 11 AM review.", ("meeting", "2026-11-06", "11:00")),
    ("Standup moved to 4 PM today.", ("meeting", "2026-11-04", "16:00")),
    ("Reminder: DBMS viva on 12th, be there by 9:30 am", ("exam", "2026-11-12", "09:30")),
    ("Your invoice #4821 is due on Nov 15.", ("payment", "2026-11-15", None)),
    ("Assignment 3 submission by 20/11, before midnight", ("assignment", "2026-11-20", "23:59")),
    ("Mid-sem exam tomorrow at 2pm in hall B", ("exam", "2026-11-05", "14:00")),
    ("Lab record due day after tomorrow", ("assignment", "2026-11-06", None)),
    ("Project demo next wednesday 3:00 pm", ("meeting", "2026-11-11", "15:00")),
    ("Fees due 5 Jan", ("payment", "2027-01-05", None)),           # already passed this year -> next year
    ("Quiz on the 2nd", ("exam", "2026-12-02", None)),              # the 2nd has passed -> next month
    ("Subject: Thesis draft\n\nPlease submit by Friday EOD", ("assignment", "2026-11-06", "23:59")),
])
def test_finds_deadlines(text, expected):
    assert one(text) == expected
@pytest.mark.parametrize("text", [
    "Loved your last post! Where did you learn design?",        # no date, no purpose
    "Let's catch up on Friday!",                                 # date but nothing it's for
    "I sat through the whole lecture",                           # 'sat' isn't Saturday
    "Takes 1-2 days for the report",                             # '1-2' isn't a date
    "Best 1st year project I've seen",                           # '1st' isn't a date
    "The exam was on 3rd Nov",                                   # already over
])
def test_ignores_non_deadlines(text):
    assert extract(text, NOW) == []
def test_same_weekday_means_next_week():
    # NOW is a Wednesday: "by Wednesday" means next week's, not today.
    assert one("Submit the report by Wednesday") == ("assignment", "2026-11-11", None)
    assert one("Submit the report today") == ("assignment", "2026-11-04", None)
def test_title_uses_subject_or_first_sentence():
    assert extract("Subject: Thesis draft\n\nPlease submit by Friday", NOW)[0]["title"] == "Thesis draft"
    assert extract("Can you get the report done by Monday? Thanks!", NOW)[0]["title"] == "Can you get the report done by Monday?"
