import time
import pytest
from aide.core.classifier import classify
from aide.config import load_profile
from aide.core.drafter import MockDrafter, build_system_prompt
from aide.config import load_rules
def test_fixture_count(samples):
    assert len(samples) == 10
@pytest.mark.parametrize("text,bucket,category", [
    ("Can you lend me 2,000 rupees till Friday?", "ask", "money"),
    ("Share your bank account number to receive the refund", "never", "personal_info"),
    ("Thanks, the photos are yours to keep!", "auto", "thanks"),
    ("qwerty zxcv", "ask", "general"),
])
def test_classifier_extra_cases(text, bucket, category):
    c = classify(text)
    assert (c.bucket, c.category) == (bucket, category)
@pytest.mark.parametrize("i", range(10))
def test_classifier_buckets(samples, i):
    s = samples[i]
    assert classify(s["text"], s["from"]).bucket == s["expected_bucket"], s
def test_prompt_handles_empty_examples():
    profile = load_profile()
    assert profile["example_replies"] == []
    prompt = build_system_prompt(profile, load_rules())
    assert "No real example replies" in prompt
    assert "Sri Vardhan" in prompt
    assert "Never agree to send, lend or transfer money" in prompt
def test_prompt_includes_examples_when_present():
    profile = load_profile()
    profile["example_replies"] = [{"to": "friend", "message": "lunch?", "reply": "yes!"}]
    prompt = build_system_prompt(profile, load_rules())
    assert "<examples>" in prompt and "yes!" in prompt
def test_mock_drafter_is_deterministic():
    d = MockDrafter()
    a = d.draft(channel="gmail", sender="Professor", text="Please confirm you'll attend Friday's 11 AM review.")
    b = d.draft(channel="gmail", sender="Professor", text="Please confirm you'll attend Friday's 11 AM review.")
    assert a == b and a.draft.startswith("Good morning Professor")
