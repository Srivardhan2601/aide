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


def test_later_phases_are_not_counted_as_missing(client):
    body = client.get("/api/setup").json()
    later = [c for c in body["checks"] if c["status"] == "later"]
    assert {c["id"] for c in later} == {"calendar", "telegram", "phone"}
    assert body["needed"] == len(body["checks"]) - len(later)


def test_data_check_sees_imported_replies(client):
    assert by_id(client.get("/api/setup").json())["data"]["status"] == "todo"
    client.post("/api/messages", json={"channel": "gmail", "from": "Riya", "text": "Are you coming tomorrow?"})
    body = client.get("/api/setup").json()
    assert by_id(body)["data"]["status"] == "ok"
    assert body["ready"] >= 1


def test_gmail_steps_are_for_aide2(client):
    steps = " ".join(by_id(client.get("/api/setup").json())["gmail"]["steps"])
    assert "aide.gmail_signin" in steps and "start-with-gmail" not in steps


def test_a_broken_gmail_sign_in_does_not_stop_aide(tmp_path, monkeypatch):
    from aide.channels import gmail
    token = tmp_path / "token.json"
    token.write_text("{}", encoding="utf-8")
    monkeypatch.setattr(gmail, "TOKEN_FILE", token)
    assert gmail.connect() is None
