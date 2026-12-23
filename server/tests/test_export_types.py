"""The app's TypeScript types match what the server actually returns."""
import pytest

from aide.export_types import OUT, render, ts


def test_app_types_are_up_to_date():
    assert OUT.read_text(encoding="utf-8") == render(), "Run: python -m aide.export_types"


def test_unknown_shapes_fail_loudly():
    with pytest.raises(KeyError):
        ts({"type": "object"})
