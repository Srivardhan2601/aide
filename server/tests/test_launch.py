"""The launcher: starts Aide in the background once, opens it, stops it, and won't fight another app for the port."""
import http.server
import socket
import threading

import pytest

from aide import launch


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def where(tmp_path, monkeypatch):
    monkeypatch.setattr(launch, "LOG_DIR", tmp_path / "logs")
    monkeypatch.setattr(launch, "PID_FILE", tmp_path / "aide.pid")
    monkeypatch.setenv("AIDE_DB", str(tmp_path / "aide.db"))
    port = free_port()
    monkeypatch.setenv("AIDE_PORT", str(port))
    opened = []
    monkeypatch.setattr(launch.webbrowser, "open", opened.append)
    monkeypatch.setattr(launch, "tell", lambda m: opened.append(("told", m)))
    return tmp_path, port, opened


def test_free_port_is_free():
    assert launch.probe(free_port()) == "free"


def test_starts_in_background_then_reuses_and_stops(where):
    tmp, port, opened = where
    try:
        assert launch.main([]) == 0
        assert launch.probe(port) == "aide2"
        assert opened == [launch.url(port)]
        assert (tmp / "logs" / "aide.log").read_text(encoding="utf-8")  # output went to the log
        pid = (tmp / "aide.pid").read_text()
        assert launch.main(["--no-browser"]) == 0  # already up: nothing new started
        assert (tmp / "aide.pid").read_text() == pid
        assert opened == [launch.url(port)]
    finally:
        assert launch.main(["--stop", "--no-browser"]) == 0
    assert launch.probe(port) == "free"
    assert not (tmp / "aide.pid").exists()


def test_wont_start_when_another_app_has_the_port(where):
    _, port, opened = where

    class Other(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 - looks like Aide 1: answers, but isn't Aide 2
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"ok": true}')

        def log_message(self, *a):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", port), Other)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        assert launch.probe(port) == "other"
        assert launch.main([]) == 1
        assert opened and opened[0][0] == "told" and "Aide 1" in opened[0][1]
    finally:
        srv.shutdown()
        srv.server_close()


def test_stop_without_a_running_server(where):
    assert launch.main(["--stop", "--no-browser"]) == 1


def test_health_says_it_is_aide2(client):
    assert client.get("/api/health").json()["app"] == "aide2"
