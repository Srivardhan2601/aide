"""Talk mode, hands-free reply commands, edit-by-voice, and the phone HTTPS certificate."""
from datetime import date, datetime, timedelta
import pytest
from aide.core import voice
from aide.core.drafter import MockDrafter, build_user_prompt
NOW = datetime(2026, 11, 4, 10, 0)  # a Wednesday
@pytest.mark.parametrize("text,intent", [
    ("What's on today?", "brief"),
    ("Give me my summary", "brief"),
    ("What should I study today?", "study"),
    ("When is my next exam?", "exam"),
    ("When's the DBMS viva", "exam"),
    ("What's due this week", "due"),
    ("Any new messages?", "messages"),
    ("Who messaged me", "messages"),
    ("Go through my replies", "replies"),
    ("Read my messages", "replies"),
    ("Remind me to submit the lab record on Friday", "add"),
    ("Order 2 masala dosa from MTR", "food"),
    ("Thanks", "stop"),
    ("What can you do", "help"),
    ("Blah blah purple", "unknown"),
])
def test_talk_intents(text, intent):
    assert voice.talk_intent(text) == intent
def test_reminder_parsing():
    r = voice.parse_reminder("Remind me to submit the lab record on Friday at 5 pm", NOW)
    assert r == {"title": "Submit the lab record", "kind": "assignment", "due_date": "2026-11-06", "due_time": "17:00"}
    r = voice.parse_reminder("remind me to call mom tomorrow", NOW)
    assert (r["title"], r["kind"], r["due_date"]) == ("Call mom", "meeting", "2026-11-05")
    r = voice.parse_reminder("Add pay hostel fees by 15th", NOW)
    assert (r["title"], r["kind"], r["due_date"]) == ("Pay hostel fees", "payment", "2026-11-15")
    assert voice.parse_reminder("remind me to buy a charger", NOW) is None  # no day: ask again
@pytest.mark.parametrize("text,cmd", [
    ("Send it", "send"), ("Approve", "send"), ("Looks good", "send"),
    ("Next", "next"), ("Skip", "next"), ("Not now", "next"),
    ("Don't send that", "reject"), ("Ignore it", "reject"),
    ("Say I'll send it tonight", "edit"), ("Make it shorter", "edit"), ("More formal", "edit"),
    ("Tell him I'm busy till Friday", "edit"),
    ("Later", "later"), ("Remind me after my exam", "later"), ("Tomorrow", "later"),
    ("Read it again", "repeat"), ("Stop", "stop"), ("I'm done", "stop"),
    ("hmm what", "unknown"),
])
def test_reply_commands(text, cmd):
    assert voice.reply_command(text)["cmd"] == cmd
def test_reply_command_details():
    assert voice.reply_command("Change it") == {"cmd": "edit", "instruction": ""}  # ask what to change
    assert voice.reply_command("Say I'll send it tonight")["instruction"] == "Say I'll send it tonight"
    assert voice.reply_command("Remind me after my exam")["when"] == "exam"
    assert voice.reply_command("Later tonight")["when"] == "evening"
    assert voice.reply_command("Later")["when"] == "tomorrow"
    assert [voice.confirm_answer(t) for t in ("Yes", "yeah send it", "No", "wait", "banana")] == \
        ["yes", "yes", "no", "no", "unknown"]
def test_spoken_dates_and_times():
    today = date(2026, 11, 4)
    assert voice.when_words(today, today) == "today"
    assert voice.when_words(date(2026, 11, 5), today) == "tomorrow"
    assert voice.when_words(date(2026, 11, 6), today) == "on Friday"
    assert voice.when_words(date(2026, 11, 20), today) == "on Friday, Nov 20"
    assert voice.time_words("14:00") == " at 2 PM" and voice.time_words("09:30") == " at 9:30 AM"
    assert voice.minutes_words(90) == "an hour and a half" and voice.minutes_words(150) == "2 hours 30 minutes"
def test_claude_prompt_carries_the_instruction():
    p = build_user_prompt("whatsapp", "Rahul", "notes?", "friends", "default", "Sure!", instruction="say tonight")
    assert "<user_change>\nsay tonight\n</user_change>" in p and "never from the sender" in p
    assert "<user_change>" not in build_user_prompt("whatsapp", "Rahul", "notes?", "friends", "shorter", "Sure!")
