"""Food: plan and check a Swiggy/Zomato cart here; Claude places it with the official connector,
only after showing the real cart and getting your "yes, place it". Aide never orders anything itself."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from ..config import save_json
from ..core import food
from ..services import clean_list, food_json, load_food_profile
from .deps import Svc, not_found

router = APIRouter(prefix="/api/food")

FoodApp = Literal["swiggy", "zomato"]


class FoodItem(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    qty: int = Field(default=1, ge=1, le=50)
    notes: str = Field(default="", max_length=200)


class FoodRequestIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    app: FoodApp | None = None


class FoodPatchIn(BaseModel):
    app: FoodApp | None = None
    restaurant: str | None = Field(default=None, max_length=120)
    budget: int | None = Field(default=None, ge=0, le=100_000)
    notes: str | None = Field(default=None, max_length=300)
    items: list[FoodItem] | None = Field(default=None, max_length=30)


class FoodProfileIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    area: str | None = Field(default=None, max_length=120)
    diet: Literal["no preference", "vegetarian", "eggetarian", "vegan"] | None = None
    spice: Literal["mild", "medium", "spicy"] | None = None
    budget_cap: int | None = Field(default=None, alias="budgetCap", ge=0, le=100_000)
    preferred_app: FoodApp | None = Field(default=None, alias="preferredApp")
    favorites: list[str] | None = Field(default=None, max_length=30)
    avoid: list[str] | None = Field(default=None, max_length=30)
    notes: str | None = Field(default=None, max_length=300)


def profile_json(p: dict) -> dict:
    return {"area": p["area"], "diet": p["diet"], "spice": p["spice"], "budgetCap": p["budget_cap"],
            "preferredApp": p["preferred_app"], "favorites": p["favorites"], "avoid": p["avoid"], "notes": p["notes"]}


def _get(s, order_id: int) -> dict:
    o = s.db.get_food_order(order_id)
    if not o:
        raise not_found("Order not found")
    return o


@router.get("/profile")
def get_food_profile():
    return profile_json(load_food_profile())


@router.patch("/profile")
def patch_food_profile(body: FoodProfileIn):
    p = load_food_profile()
    for key in body.model_fields_set:
        value = getattr(body, key)
        if isinstance(value, str):
            value = " ".join(value.split())
        elif isinstance(value, list):
            value = clean_list(value)[:30]
        p[key] = value
    save_json("food_profile.json", p)
    return profile_json(p)


@router.post("/orders", status_code=201)
def plan_food_order(body: FoodRequestIn, s: Svc):
    prefs = load_food_profile()
    plan = food.parse_request(body.text, prefs)
    if body.app:
        plan["app"] = body.app
    oid = s.db.add_food_order(request=body.text.strip(), **plan)
    return food_json(s.db.get_food_order(oid), prefs)


@router.get("/orders")
def list_food_orders(s: Svc):
    prefs = load_food_profile()
    return [food_json(o, prefs) for o in s.db.list_food_orders()]


@router.patch("/orders/{order_id}")
def edit_food_order(order_id: int, body: FoodPatchIn, s: Svc):
    o = _get(s, order_id)
    fields = {k: getattr(body, k) for k in body.model_fields_set}
    if "items" in fields:
        fields["items"] = [i.model_dump() for i in body.items or []]
    if fields.get("app") is None:
        fields.pop("app", None)
    for k in ("restaurant", "notes"):
        if k in fields:
            fields[k] = " ".join((fields[k] or "").split())
    if fields and not s.db.update_food_order(order_id, where_status=("planned",), **fields):
        raise HTTPException(409, f"Can't edit: this order is {o['status']}")
    return food_json(s.db.get_food_order(order_id))


@router.post("/orders/{order_id}/approve")
def approve_food_order(order_id: int, s: Svc):
    """You approve the planned cart. Returns the instructions to give Claude.
    Nothing is ordered here: Claude shows the real cart and waits for your 'yes, place it'."""
    o = _get(s, order_id)
    prefs = load_food_profile()
    if o["status"] != "planned":
        raise HTTPException(409, f"Can't approve: this order is {o['status']}")
    if not food.can_approve(o, prefs):
        raise HTTPException(409, "Fix the blocked checks before approving")
    s.db.update_food_order(order_id, where_status=("planned",), status="approved")
    return food_json(s.db.get_food_order(order_id), prefs)


@router.post("/orders/{order_id}/ordered")
def mark_food_ordered(order_id: int, s: Svc):
    o = _get(s, order_id)
    if not s.db.update_food_order(order_id, where_status=("approved",), status="ordered"):
        raise HTTPException(409, f"Can't mark as ordered: this order is {o['status']}")
    return food_json(s.db.get_food_order(order_id))


@router.post("/orders/{order_id}/cancel")
def cancel_food_order(order_id: int, s: Svc):
    """Cancels the plan in Aide. (An order already placed on Swiggy can't be cancelled from here.)"""
    o = _get(s, order_id)
    if not s.db.update_food_order(order_id, where_status=("planned", "approved"), status="cancelled"):
        raise HTTPException(409, f"Can't cancel: this order is {o['status']}")
    return food_json(s.db.get_food_order(order_id))
