"""The Setup screen's checklist."""


def by_id(body):
    return {c["id"]: c for c in body["checks"]}


def test_setup_lists_every_piece(client):
    body = client.get("/api/setup").json()
    checks = by_id(body)
    assert set(checks) == {"claude", "gmail", "data", "calendar", "telegram", "phone"}
    for c in body["checks"]:
        assert c["status"] in ("ok", "todo", "later")
        assert c["title"] and c["detail"]


def test_missing_pieces_say_what_to_do(client):
    checks = by_id(client.get("/api/setup").json())
    # Tests run with the mock drafter and Gmail off: both need setting up, with steps.
    assert checks["claude"]["status"] == "todo" and checks["claude"]["steps"]
    assert checks["gmail"]["status"] == "todo" and checks["gmail"]["steps"]


def test_every_piece_counts_now(client):
    body = client.get("/api/setup").json()
    assert body["needed"] == len(body["checks"]) and "later" not in {c["status"] for c in body["checks"]}


def test_data_check_sees_imported_replies(client):
    assert by_id(client.get("/api/setup").json())["data"]["status"] == "todo"
    client.post("/api/messages", json={"channel": "gmail", "from": "Riya", "text": "Are you coming tomorrow?"})
    body = client.get("/api/setup").json()
    assert by_id(body)["data"]["status"] == "ok"
    assert body["ready"] >= 1
