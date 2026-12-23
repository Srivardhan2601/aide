"""Setup: honest status for each piece, and connecting Gmail from the app. No real Google or Claude calls."""
import time
from types import SimpleNamespace

import pytest

from aide.channels import gmail

GOOD = {"installed": {"client_id": "id", "client_secret": "s", "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                      "token_uri": "https://oauth2.googleapis.com/token"}}


@pytest.fixture(autouse=True)
def private_files(tmp_path, monkeypatch):
    monkeypatch.setattr(gmail, "CREDENTIALS_FILE", tmp_path / "secrets" / "credentials.json")
    monkeypatch.setattr(gmail, "TOKEN_FILE", tmp_path / "secrets" / "token.json")


def gmail_state(client):
    return client.get("/api/setup").json()["gmail"]


def wait_for(client, state):
    for _ in range(50):
        if gmail_state(client)["state"] == state:
            return
        time.sleep(0.02)
    pytest.fail(f"still {gmail_state(client)}")


def test_fresh_install_says_what_is_missing(client):
    s = client.get("/api/setup").json()
    assert (s["claude"]["state"], s["about"]["state"], s["gmail"]["state"]) == ("todo", "todo", "needs_file")
    client.patch("/api/profile", json={"formOfAddress": "Sri", "availability": "evenings"})
    assert client.get("/api/setup").json()["about"] == {"state": "done", "detail": "Aide calls you Sri."}


@pytest.mark.parametrize("bad", [
    {}, {"web": GOOD["installed"]}, {"installed": {"client_id": "x"}},
    {"installed": {**GOOD["installed"], "token_uri": "https://evil.example/token"}},
])
def test_wrong_sign_in_files_are_refused(client, bad):
    assert client.put("/api/setup/gmail/file", json={"file": bad}).status_code == 422
    assert not gmail.CREDENTIALS_FILE.exists()


def test_connect_and_disconnect_gmail(client, monkeypatch):
    assert client.post("/api/setup/gmail/signin").status_code == 409  # no file yet
    assert client.put("/api/setup/gmail/file", json={"file": GOOD}).json()["gmail"]["state"] == "needs_signin"
    monkeypatch.setattr(gmail, "sign_in", lambda: gmail.save_private(gmail.TOKEN_FILE, "{}"))
    monkeypatch.setattr(gmail, "connect", lambda: SimpleNamespace(fetch_new=lambda seen: []))
    client.post("/api/setup/gmail/signin")
    wait_for(client, "connected")
    assert client.get("/api/health").json()["gmail"] is True
    client.app_ref.state.services.check_gmail()
    assert gmail_state(client)["lastCheck"]
    assert client.post("/api/setup/gmail/disconnect").json()["gmail"]["state"] == "needs_signin"
    assert not gmail.TOKEN_FILE.exists()


def test_unfinished_sign_in_says_so(client, monkeypatch):
    client.put("/api/setup/gmail/file", json={"file": GOOD})

    def closed():
        raise TimeoutError
    monkeypatch.setattr(gmail, "sign_in", closed)
    client.post("/api/setup/gmail/signin")
    wait_for(client, "problem")
    assert "wasn't finished" in gmail_state(client)["detail"]


def test_expired_sign_in_is_explained_and_does_not_stop_aide(client, monkeypatch):
    def expired():
        raise gmail.SignInExpired
    monkeypatch.setattr(gmail, "connect", expired)
    client.app_ref.state.services.connect_gmail()
    assert "expired" in gmail_state(client)["detail"]


def test_damaged_sign_in_counts_as_expired():
    gmail.save_private(gmail.TOKEN_FILE, "{}")
    with pytest.raises(gmail.SignInExpired):
        gmail.connect()


def test_real_email_goes_back_to_the_queue_when_gmail_is_disconnected(client):
    s = client.app_ref.state.services
    aid = s.ingest("gmail", "Prof. Rao", "Please confirm you'll attend Friday's review.")
    s.db.add_gmail_link(s.db.get_approval(aid)["message_id"], gmail_id="m1", thread_id="t1", reply_to="rao@uni.edu",
                        subject="Review", rfc_message_id="<m1>", references_hdr="")
    client.post(f"/api/approvals/{aid}/approve")
    time.sleep(1.2)
    assert client.get(f"/api/approvals/{aid}").json()["status"] == "pending"
    assert client.get("/api/sent").json() == []


def test_key_check_explains_each_failure(client):
    class AuthenticationError(Exception): ...
    class NotFoundError(Exception): ...
    class APIConnectionError(Exception): ...
    class APIError(Exception): ...
    s = client.app_ref.state.services
    assert client.post("/api/setup/claude/check").json()["state"] == "todo"

    def answer(error=None):
        def retrieve(model, timeout):
            if error:
                raise error
        sdk = SimpleNamespace(AuthenticationError=AuthenticationError, NotFoundError=NotFoundError,
                              APIConnectionError=APIConnectionError, APIError=APIError)
        s.drafter = SimpleNamespace(kind="claude", anthropic=sdk, client=SimpleNamespace(models=SimpleNamespace(retrieve=retrieve)))
        return client.post("/api/setup/claude/check").json()
    assert answer()["state"] == "done"
    assert "didn't accept your key" in answer(AuthenticationError())["detail"]
    assert "internet" in answer(APIConnectionError())["detail"]
    assert answer(APIError())["state"] == "problem"


def test_first_requests_together_get_a_complete_config(tmp_path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor

    from aide import config
    monkeypatch.delenv("AIDE_CONFIG_DIR")
    for i in range(20):  # a race, so give it chances to show
        monkeypatch.setattr(config, "DATA_DIR", tmp_path / f"fresh{i}")
        with ThreadPoolExecutor(8) as pool:
            assert all(p["name"] for p in pool.map(lambda _: config.load_profile(), range(8)))


def test_setup_sees_imported_replies(client):
    assert client.get("/api/setup").json()["data"]["state"] == "todo"
    client.post("/api/messages", json={"channel": "gmail", "from": "Riya", "text": "Are you coming tomorrow?"})
    assert client.get("/api/setup").json()["data"]["state"] == "done"
