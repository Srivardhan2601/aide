"""Your settings folder is created once, whole, on first use."""
from concurrent.futures import ThreadPoolExecutor

from aide import config


def test_many_first_requests_at_once(tmp_path, monkeypatch):
    monkeypatch.delenv("AIDE_CONFIG_DIR")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    with ThreadPoolExecutor(8) as ex:
        got = list(ex.map(lambda _: config.load_json("food_profile.json")["spice"], range(40)))
    assert set(got) == {"medium"} and not (tmp_path / "data" / "config.new").exists()
