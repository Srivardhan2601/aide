"""Phone access: only paired phones, only through your own Tailscale address, and never laptop-only settings."""
import json
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from aide import tailscale
from aide.db.store import iso, utcnow
from aide.push import allowed_endpoint

HOST = "laptop.tail1234.ts.net"
TS = {"X-Forwarded-For": "100.64.0.9", "X-Forwarded-Proto": "https", "X-Forwarded-Host": HOST}  # Tailscale adds these
ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc"
SUB = {"endpoint": ENDPOINT, "keys": {"p256dh": "B" * 87, "auth": "a" * 22}}


def phone_for(client, **headers):
    return TestClient(client.app_ref, base_url=f"https://{HOST}", headers={**TS, "User-Agent": "iPhone", **headers})


@pytest.fixture
def svc(client):
    return client.app_ref.state.services


@pytest.fixture
def phone(client, svc):
    svc.devices.set_host(HOST)
    return phone_for(client)


@pytest.fixture
def paired(client, phone):
    code = client.post("/api/phone/code").json()["pin"]
    assert phone.post("/api/pair", json={"pin": code}).status_code == 200
    return phone


# ----- getting in -----
def test_an_unpaired_phone_gets_nothing(client, phone):
    for path in ("/api/approvals", "/api/health", "/api/setup", "/api/brief", "/%61pi/approvals", "/api/phone"):
        assert phone.get(path).status_code == 401, path
    r = phone.post("/api/messages", json={"channel": "gmail", "from": "x", "text": "y"})
    assert r.status_code == 401 and r.json()["detail"] == "pair"
    assert client.get("/api/approvals").json() == []


def test_every_api_route_needs_a_pass(client, phone):
    """New routes are covered too, without anyone remembering to protect them."""
    checked = 0
    for path, methods in client.get("/openapi.json").json()["paths"].items():
        for method in methods:
            if path.startswith("/api") and path != "/api/pair":
                url = path.replace("{", "").replace("}", "")
                assert phone.request(method, url).status_code == 401, (method, path)
                checked += 1
    assert checked > 40


def test_a_paired_phone_can_review_but_not_change_laptop_settings(client, paired):
    aid = client.post("/api/messages", json={"channel": "whatsapp", "from": "Riya", "text": "free today?"}).json()["id"]
    assert paired.get("/api/health").json()["laptop"] is False
    assert client.get("/api/health").json()["laptop"] is True
    ok = paired.post(f"/api/approvals/{aid}/reject", headers={"Origin": f"https://{HOST}"})
    assert ok.status_code == 200
    for method, path in (("GET", "/api/backup"), ("POST", "/api/backup/restore"), ("PUT", "/api/autosend"),
                         ("PUT", "/api/setup/gmail/file"), ("POST", "/api/setup/gmail/signin"), ("POST", "/api/setup/gmail/disconnect"),
                         ("GET", "/api/phone"), ("POST", "/api/phone/on"), ("POST", "/api/phone/off"),
                         ("POST", "/api/phone/code"), ("DELETE", "/api/phone/devices/x"), ("GET", "/api/phone/qr.svg")):
        assert paired.request(method, path, json={}).status_code == 403, path


def test_the_pass_is_a_locked_down_cookie(client, phone):
    code = client.post("/api/phone/code").json()["pin"]
    c = phone.post("/api/pair", json={"pin": code}).headers["set-cookie"]
    assert c.startswith("__Host-") and all(x in c for x in ("HttpOnly", "Secure", "SameSite=strict", "Path=/"))


def test_pretending_to_be_the_laptop_does_not_work(client, phone):
    for h in ({"Host": "localhost:8000"}, {"Host": "127.0.0.1:8000"}, {"Host": "testserver"}):
        assert phone.get("/api/approvals", headers=h).status_code == 403
    # Any one forwarding header is enough to count as remote.
    for name in ("X-Forwarded-For", "X-Forwarded-Host", "Tailscale-User-Login", "Forwarded"):
        assert client.get("/api/approvals", headers={name: "x"}).status_code == 403


def test_the_public_internet_is_refused_even_with_a_pass(paired):
    assert paired.get("/api/health", headers={"Tailscale-Funnel-Request": "?1"}).status_code == 403
    assert paired.get("/", headers={"Tailscale-Funnel-Request": "?1"}).status_code == 403


def test_other_addresses_and_websites_are_refused(client, paired):
    assert paired.get("/api/health", headers={"Host": "other.tail1234.ts.net"}).status_code == 403
    assert client.get("/api/health", headers={"Host": "192.168.1.5:8000"}).status_code == 403
    for origin in ("https://evil.example", "http://localhost:8000", f"http://{HOST}"):
        assert paired.post("/api/capture", json={"text": "hi"}, headers={"Origin": origin}).status_code == 403


def test_turning_it_off_shuts_out_paired_phones(client, paired):
    client.post("/api/phone/off")
    assert paired.get("/api/health").status_code == 403


# ----- pairing -----
def test_codes_work_once_and_expire(client, phone, svc):
    code = client.post("/api/phone/code").json()["pin"]
    assert phone.post("/api/pair", json={"pin": code}).status_code == 200
    assert phone_for(client).post("/api/pair", json={"pin": code}).status_code == 403
    svc.db.set_setting("pair_pin", {"pin": "123456", "expires": iso(utcnow() - timedelta(seconds=1))})
    assert phone_for(client).post("/api/pair", json={"pin": "123456"}).status_code == 403


def test_guessing_is_locked_out(client, phone):
    code = client.post("/api/phone/code").json()["pin"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        assert phone.post("/api/pair", json={"pin": wrong}).status_code == 403
    assert phone.post("/api/pair", json={"pin": code}).status_code == 429  # even the right one


def test_no_code_before_phone_access_is_on(client):
    assert client.post("/api/phone/code").status_code == 409


def test_removing_a_phone_ends_its_access_and_notifications(client, paired, svc):
    assert paired.post("/api/push/subscribe", json=SUB).status_code == 204
    [d] = svc.devices.list()
    assert d["name"] == "iPhone" and "hash" not in d
    assert client.delete(f"/api/phone/devices/{d['id']}").status_code == 204
    assert paired.get("/api/health").status_code == 401
    assert svc.push.subs() == []


def test_a_pass_runs_out(paired, svc):
    [d] = svc.db.get_setting("devices")
    svc.db.set_setting("devices", [{**d, "created": iso(utcnow() - timedelta(days=91))}])
    assert paired.get("/api/health").status_code == 401


def test_backups_never_hold_phone_secrets(client, paired):
    client.get("/api/push")
    text = client.get("/api/backup").text
    for key in ("pair_pin", "devices", "phone_host", "push_keys", "push_subs"):
        assert f'"{key}"' not in text


# ----- Tailscale -----
class FakeTailscale:
    def __init__(self, monkeypatch, *, state="Running", serve=None, on_serve="ok"):
        self.state, self.serve, self.on_serve, self.calls = state, serve or {}, on_serve, []
        monkeypatch.setattr(tailscale, "exe", lambda: "tailscale")
        monkeypatch.setattr(tailscale, "run", self.run)

    def run(self, *args, timeout=15):
        self.calls.append(args)
        if args[0] == "status":
            return 0, json.dumps({"BackendState": self.state, "Self": {"DNSName": HOST + "."}})
        if args[:2] == ("serve", "status"):
            return 0, json.dumps(self.serve)
        if args[-1] == "off":
            self.serve = {}
            return 0, ""
        if self.on_serve != "ok":
            return self.on_serve
        self.serve = {"TCP": {"443": {"HTTPS": True}}, "Web": {f"{HOST}:443": {"Handlers": {"/": {"Proxy": args[-1]}}}}}
        return 0, ""


def test_turn_on_and_off(client, monkeypatch):
    fake = FakeTailscale(monkeypatch)
    assert client.get("/api/phone").json()["state"] == "off"
    on = client.post("/api/phone/on").json()
    assert on["state"] == "on" and on["url"] == f"https://{HOST}"
    assert "<svg" in client.get("/api/phone/qr.svg").text
    assert client.post("/api/phone/off").json()["state"] == "off" and fake.serve == {}
    assert not any("funnel" in a for call in fake.calls for a in call)


@pytest.mark.parametrize("code", [0, None])  # it exits, or waits for the page to be approved
def test_turn_on_passes_along_the_page_to_approve(client, monkeypatch, code):
    page = "https://login.tailscale.com/f/serve?node=abc"
    FakeTailscale(monkeypatch, on_serve=(code, f"Serve is not enabled on your tailnet.\n\n         {page}\n"))
    r = client.post("/api/phone/on").json()
    assert r["state"] == "off" and r["problemUrl"] == page
    assert client.app_ref.state.services.devices.host() is None


def test_something_else_shared_by_tailscale_is_left_alone(client, monkeypatch):
    other = {"TCP": {"443": {"HTTPS": True}}, "Web": {f"{HOST}:443": {"Handlers": {"/": {"Proxy": "http://127.0.0.1:3000"}}}}}
    fake = FakeTailscale(monkeypatch, serve=other)
    assert "something else" in client.post("/api/phone/on").json()["problem"]
    client.post("/api/phone/off")
    assert fake.serve == other


def test_signed_out_and_missing_say_what_to_do(client, monkeypatch):
    assert client.get("/api/phone").json()["state"] == "missing"
    FakeTailscale(monkeypatch, state="NeedsLogin")
    assert client.get("/api/phone").json()["state"] == "signed_out"
    assert "sign in" in client.post("/api/phone/on").json()["problem"]


# ----- notifications -----
def test_only_real_push_services():
    assert allowed_endpoint(ENDPOINT) and allowed_endpoint("https://web.push.apple.com/x")
    for bad in ("http://fcm.googleapis.com/x", "https://evil.example/x", "https://127.0.0.1/x", "https://[bad",
                "https://fcm.googleapis.com.evil.example/", "https://fcm.googleapis.com:8443/",
                "https://a@fcm.googleapis.com/", "https://evilpush.apple.com/"):
        assert not allowed_endpoint(bad), bad


@pytest.fixture
def pushed(svc, monkeypatch):
    out = []
    monkeypatch.setattr(svc.push, "send", lambda title, body, **k: out.append((title, body)) or 1)
    return out


def test_notifications_name_the_sender_never_the_message(client, svc, pushed):
    a = svc.ingest("gmail", "Riya", "my secret is 42, are you free?")
    assert svc.notify_new([a]) == 1
    assert pushed[0][0] == "Riya" and "42" not in str(pushed)
    b = svc.ingest("gmail", "Arjun", "you around?")
    svc.notify_new([a, b])
    assert pushed[1] == ("2 replies to review", "Riya, Arjun")


def test_quiet_mode_only_lets_urgent_through(client, svc, pushed):
    client.put("/api/quiet", json={"until": iso(utcnow() + timedelta(hours=1))})
    svc.notify_new([svc.ingest("gmail", "Riya", "are you free?")])
    assert pushed == []
    svc.notify_new([svc.ingest("gmail", "Riya", "call me, it's urgent")])
    assert len(pushed) == 1


def test_a_real_encrypted_push_and_a_dead_subscription(svc, monkeypatch):
    """Encrypts and signs for real; only the network call is faked."""
    import base64

    import pywebpush
    from cryptography.hazmat.primitives import serialization as ser
    from cryptography.hazmat.primitives.asymmetric import ec
    pub = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(ser.Encoding.X962, ser.PublicFormat.UncompressedPoint)
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()  # noqa: E731
    svc.push.subscribe("laptop", {"endpoint": ENDPOINT, "keys": {"p256dh": b64(pub), "auth": b64(b"0" * 16)}})
    sent, status = [], 201

    def post(url, data=None, headers=None, **kw):
        sent.append((url, data, headers))
        r = pywebpush.requests.Response()
        r.status_code = status
        return r

    monkeypatch.setattr(pywebpush.requests, "post", post)
    assert svc.push.send("Riya", "hello") == 1
    url, data, headers = sent[0]
    assert url == ENDPOINT and b"Riya" not in data and svc.push.public_key() in str(headers)
    status = 410
    assert svc.push.send("Riya", "hello") == 0
    assert svc.push.subs() == []
