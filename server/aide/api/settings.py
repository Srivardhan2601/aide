"""Settings and history: health, activity, learned replies, profile, rules, auto-send, backup/restore."""
from __future__ import annotations

import json
import logging
import os
from datetime import datetime

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from ..config import load_json, load_profile, load_rules, save_json
from ..db.store import iso, utcnow
from .. import services
from ..services import Services, clean_list, norm
from .deps import LaptopOnly, Svc, not_found
from .schemas import Activity, AutoSend, Health, Learned, Profile, Rules

log = logging.getLogger("aide.settings")
router = APIRouter(prefix="/api")

BACKUP_VERSION = 1
BACKUP_TABLES = ["messages", "approvals", "sent", "daily_stats", "learned_examples", "food_orders", "deadlines",
                 "gmail_links", "kv", "study_subjects", "study_sessions", "people"]
PRIVATE_KV = {"pair_pin", "devices", "phone_host", "push_keys", "push_subs"}  # never leave this computer
CONFIG_FILES = ["style_profile.json", "rules.json", "food_profile.json"]


class ProfileIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    form_of_address: str | None = Field(default=None, alias="formOfAddress", min_length=1, max_length=60)
    availability: str | None = Field(default=None, min_length=1, max_length=200)


class RulesIn(BaseModel):
    auto: list[str] = Field(default_factory=list, max_length=30)
    ask: list[str] = Field(default_factory=list, max_length=30)
    never: list[str] = Field(default_factory=list, max_length=30)


class AutoSendIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    enabled: bool | None = None
    daily_cap: int | None = Field(default=None, alias="dailyCap", ge=1, le=50)


@router.get("/health")
def health(s: Svc, request: Request) -> Health:
    return {"ok": True, "app": "aide2", "pid": os.getpid(), "drafter": s.drafter.kind,
            "model": s.settings.model if s.drafter.kind == "claude" else None, "gmail": s.gmail is not None,
            "undoSeconds": s.settings.undo_seconds, "laptop": not request.state.remote}


@router.get("/sent")
def list_sent(s: Svc):
    return [dict(r) for r in s.db.list_sent()]


@router.get("/activity")
def activity(s: Svc, limit: int = Query(default=100, ge=1, le=500)) -> list[Activity]:
    """Replies that were sent or skipped, newest first."""
    return [{
        "id": r["id"], "channel": r["channel"], "from": r["sender"],
        "status": "sent" if r["status"] == "sent" else "skipped",
        "text": r["draft"], "original": r["original"], "at": r["sent_at"] or r["updated_at"],
        "transport": r["transport"], "edited": norm(r["draft"]) != norm(r["ai_draft"] or r["draft"]),
        "learned": bool(r["learned"]), "auto": bool(r["auto_sent"]),
    } for r in s.db.history(limit)]


@router.get("/learned")
def learned(s: Svc) -> list[Learned]:
    return [{"id": r["id"], "from": r["sender"], "channel": r["channel"], "group": r["group_name"],
             "message": r["message"], "aiDraft": r["ai_draft"], "reply": r["reply"], "at": r["created_at"]}
            for r in s.db.list_learned()]


@router.delete("/learned/{learned_id}", status_code=204)
def forget(learned_id: int, s: Svc):
    if not s.db.delete_learned(learned_id):
        raise not_found()


# ----- profile and rules ----------------------------------------------------------
def profile_json(s: Services, p: dict) -> dict:
    return {
        "name": p.get("name", ""),
        "formOfAddress": p.get("form_of_address", {}).get("value", ""),
        "availability": p.get("availability", {}).get("value", ""),
        "needsConfirming": [k for k in ("form_of_address", "availability") if p.get(k, {}).get("confirm")],
        "exampleReplies": len(p.get("example_replies") or []),
        "learnedReplies": len(s.db.list_learned()),
    }


@router.get("/profile")
def get_profile(s: Svc) -> Profile:
    return profile_json(s, load_profile())


@router.patch("/profile")
def patch_profile(body: ProfileIn, s: Svc) -> Profile:
    p = load_profile()
    for key, value in (("form_of_address", body.form_of_address), ("availability", body.availability)):
        if value is not None:
            p[key] = {"value": " ".join(value.split()), "confirm": False}
    save_json("style_profile.json", p)
    return profile_json(s, p)


def rules_json(r: dict) -> dict:
    b = r.get("buckets", {})
    return {**{k: b.get(k, {}).get("covers", []) for k in ("auto", "ask", "never")}, "hardRules": r.get("hard_rules", [])}


@router.get("/rules")
def get_rules() -> Rules:
    return rules_json(load_rules())


@router.put("/rules")
def put_rules(body: RulesIn) -> Rules:
    """Edit what each bucket covers. These guide Claude's labels; the safety rules
    (money, deadlines, personal info) are enforced in code and always apply."""
    r = load_rules()
    for k in ("auto", "ask", "never"):
        r.setdefault("buckets", {}).setdefault(k, {})["covers"] = clean_list(getattr(body, k))
    save_json("rules.json", r)
    return rules_json(r)


# ----- auto-send ----------------------------------------------------------------------
def autosend_json(s: Services) -> dict:
    a = s.autosend()
    return {"enabled": a["enabled"], "dailyCap": a["daily_cap"], "sentToday": s.db.auto_sent_since(s.start_of_today())}


@router.get("/autosend")
def get_autosend(s: Svc) -> AutoSend:
    return autosend_json(s)


@router.put("/autosend", dependencies=[LaptopOnly])
def put_autosend(body: AutoSendIn, s: Svc) -> AutoSend:
    a = s.autosend()
    if body.enabled is not None:
        a["enabled"] = body.enabled
    if body.daily_cap is not None:
        a["daily_cap"] = body.daily_cap
    s.db.set_setting("autosend", a)
    return autosend_json(s)


# ----- backup / restore (this computer only) ----------------------------------------
def export(s: Services) -> dict:
    data = {"app": "aide", "version": BACKUP_VERSION, "exportedAt": iso(utcnow()), "tables": {}, "config": {}}
    with s.db.lock:
        for t in BACKUP_TABLES:
            rows = [dict(r) for r in s.db.conn.execute(f"SELECT * FROM {t}")]
            if t == "kv":
                rows = [r for r in rows if r["key"] not in PRIVATE_KV]
            data["tables"][t] = rows
    for name in CONFIG_FILES:
        try:
            data["config"][name] = load_json(name)
        except FileNotFoundError:
            pass
    return data


@router.get("/backup", dependencies=[LaptopOnly])
def backup(s: Svc):
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M")
    return Response(json.dumps(export(s), ensure_ascii=False, indent=1), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="aide-backup-{stamp}.json"'})


def restore_data(s: Services, data: dict) -> dict:
    """Replace everything with a backup. Saves a safety copy of the current data first.
    All tables change together or not at all. Pairing secrets are never restored or overwritten."""
    if not isinstance(data, dict) or data.get("app") != "aide" or data.get("version") != BACKUP_VERSION \
            or not isinstance(data.get("tables"), dict):
        raise HTTPException(422, "That file isn't a valid Aide backup")
    services.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    safety = services.BACKUP_DIR / f"before-restore-{datetime.now().strftime('%Y-%m-%d_%H%M%S')}.json"
    safety.write_text(json.dumps(export(s), ensure_ascii=False), encoding="utf-8")

    db, counts = s.db, {}
    with db.lock:
        try:
            db.conn.execute("PRAGMA foreign_keys = OFF")
            for t in BACKUP_TABLES:
                rows = data["tables"].get(t, [])
                if not isinstance(rows, list):
                    raise ValueError(t)
                cols = {r["name"] for r in db.conn.execute(f"PRAGMA table_info({t})")}
                if t == "kv":
                    db.conn.execute(f"DELETE FROM kv WHERE key NOT IN ({','.join('?' * len(PRIVATE_KV))})", tuple(PRIVATE_KV))
                    rows = [r for r in rows if r.get("key") not in PRIVATE_KV]
                else:
                    db.conn.execute(f"DELETE FROM {t}")
                for r in rows:
                    keep = {k: v for k, v in r.items() if k in cols}
                    if keep:
                        db.conn.execute(f"INSERT INTO {t} ({', '.join(keep)}) VALUES ({', '.join('?' * len(keep))})",
                                        tuple(keep.values()))
                counts[t] = len(rows)
            db.conn.commit()
        except Exception as e:  # noqa: BLE001 - roll back to exactly what was there
            db.conn.rollback()
            raise HTTPException(422, f"Couldn't restore that backup ({type(e).__name__}). Nothing was changed.") from None
        finally:
            db.conn.execute("PRAGMA foreign_keys = ON")
    for name, content in (data.get("config") or {}).items():
        if name in CONFIG_FILES and isinstance(content, dict):
            save_json(name, content)
    log.info("Restored a backup (%s). Safety copy: %s", counts, safety)
    return {"restored": counts, "safetyCopy": safety.name}


@router.post("/backup/restore", dependencies=[LaptopOnly])
async def restore(request: Request, s: Svc):
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Send the backup as JSON")  # a plain web form can't send JSON
    try:
        data = json.loads(await request.body())
    except ValueError:
        raise HTTPException(422, "That file isn't a valid Aide backup") from None
    return restore_data(s, data)
