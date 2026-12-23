"""Write the app's TypeScript types from the server's OpenAPI schema: python -m aide.export_types

Run it after changing aide/api/schemas.py. A test fails if web/src/api/schema.ts is out of date.
"""
from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI

from .api import approvals, phone, settings, setup, study, tasks

OUT = Path(__file__).resolve().parents[2] / "web" / "src" / "api" / "schema.ts"
NAMES = ("Activity", "Approval", "AutoSend", "Brief", "Deadline", "Device", "ExamSuggestion", "GmailSetup", "Health", "Learned",
         "PairingCode", "PhoneAccess", "Profile", "Quiet", "Rules", "Setup", "SetupStep", "Stats", "Study", "StudySession", "StudySettings", "Subject")
SIMPLE = {"string": "string", "integer": "number", "number": "number", "boolean": "boolean", "null": "null"}


def ts(schema: dict) -> str:
    if "$ref" in schema:
        return schema["$ref"].rsplit("/", 1)[-1]
    if "enum" in schema:
        return " | ".join(json.dumps(v) for v in schema["enum"])
    if "anyOf" in schema:
        return " | ".join(ts(s) for s in schema["anyOf"])
    if schema["type"] == "array":
        inner = ts(schema["items"])
        return f"({inner})[]" if "|" in inner else f"{inner}[]"
    return SIMPLE[schema["type"]]  # anything new fails loudly here, rather than becoming "any"


def render() -> str:
    app = FastAPI()
    for module in (approvals, tasks, study, settings, setup, phone):
        app.include_router(module.router)
    schemas = app.openapi()["components"]["schemas"]
    out = ["// Generated from the server's OpenAPI schema by `python -m aide.export_types`. Don't edit by hand."]
    for name in NAMES:
        s = schemas[name]
        required = set(s.get("required", []))
        fields = [f"  {k}{'' if k in required else '?'}: {ts(v)};" for k, v in s["properties"].items()]
        out.append("\n".join([f"export type {name} = {{", *fields, "};"]))
    return "\n\n".join(out) + "\n"


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(render(), encoding="utf-8", newline="\n")
    print(f"Wrote {OUT}")
