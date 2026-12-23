"""ClaudeDrafter request and response handling, with a fake client (no network, no real key)."""
import json
from types import SimpleNamespace as NS

import pytest

from aide.config import DEFAULT_MODEL
from aide.core.drafter import ClaudeDrafter

GOOD = json.dumps({"draft": "Sure, see you at 5!", "confidence": "high", "bucket": "ask", "reason": "Plans."})


class FakeMessages:
    def __init__(self, resp):
        self.resp, self.calls = resp, []

    def create(self, **kw):
        self.calls.append(kw)
        return self.resp


def drafter(monkeypatch, resp, model=DEFAULT_MODEL):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-not-a-real-key")
    d = ClaudeDrafter(model)
    msgs = FakeMessages(resp)
    d.client = NS(messages=msgs, beta=NS(messages=msgs))
    d.learned_source = lambda: []
    return d, msgs


def resp(stop="end_turn", *blocks):
    return NS(stop_reason=stop, stop_details=None, content=[NS(type=t, text=x) for t, x in blocks])


def test_default_model_is_opus_5_6_with_server_side_fallback(monkeypatch):
    assert DEFAULT_MODEL == "claude-opus-5-6"
    d, msgs = drafter(monkeypatch, resp("end_turn", ("text", GOOD)))
    d.draft(channel="whatsapp", sender="Rahul", text="are we meeting at 5?")
    kw = msgs.calls[0]
    assert kw["model"] == "claude-opus-5-6" and kw["fallbacks"] == "default"
    assert kw["betas"] == ["server-side-fallback-2026-07-01"]
    assert "thinking" not in kw and "temperature" not in kw and "tool_choice" not in kw


def test_reads_the_last_text_block(monkeypatch):
    d, _ = drafter(monkeypatch, resp("end_turn", ("thinking", ""), ("text", "note"), ("text", GOOD)))
    out = d.draft(channel="whatsapp", sender="Rahul", text="are we meeting at 5?")
    assert out.draft == "Sure, see you at 5!"


@pytest.mark.parametrize("stop", ["schema_enforcement_failed", "max_tokens"])
def test_untrusted_stop_reasons_fall_back_to_a_template(monkeypatch, stop):
    d, _ = drafter(monkeypatch, resp(stop, ("text", '{"draft": "half')))
    out = d.draft(channel="whatsapp", sender="Rahul", text="are we meeting at 5?")
    assert out.confidence == "low" and "Couldn't parse the AI draft" in out.reason
