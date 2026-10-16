import importlib

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image


def test_songbooks_are_split_by_instrument(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    import app.config
    import app.main
    importlib.reload(app.config)
    main = importlib.reload(app.main)
    client = TestClient(main.app)

    folder = tmp_path / "songs" / "s1"
    folder.mkdir(parents=True)
    Image.fromarray(np.full((120, 900), 255, np.uint8)).save(folder / "000.png")
    main.db.add("Etude", "", folder.relative_to(tmp_path), 1, 1, "piano")
    main.db.add("Riff", "", folder, 1, 1, "guitar")

    assert [s["title"] for s in client.get("/api/songs?instrument=guitar").json()] == ["Riff"]
    assert [s["title"] for s in client.get("/api/songs?instrument=piano").json()] == ["Etude"]
    assert client.get("/api/songs?instrument=drums").status_code == 422
    stats = client.get("/api/stats").json()
    assert stats["piano"]["songs"] == 1 and stats["guitar"]["songs"] == 1

    sid = client.get("/api/songs?instrument=guitar").json()[0]["id"]
    assert client.patch(f"/api/songs/{sid}", json={"title": "Riff 2"}).status_code == 200
    assert client.get(f"/api/songs/{sid}/lines/0.png").headers["content-type"] == "image/png"
    r = client.post("/api/songbook", json={"title": "Book", "song_ids": [sid]})
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


def test_note_reading_is_piano_only(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    import app.config
    import app.main
    importlib.reload(app.config)
    main = importlib.reload(app.main)
    client = TestClient(main.app)
    sid = main.db.add("Riff", "", "songs/x", 1, 1, "guitar")
    assert client.post(f"/api/songs/{sid}/omr").status_code == 400
    assert client.get(f"/api/songs/{sid}/score.musicxml").status_code == 404
    assert client.get(f"/api/songs/{sid}").json()["omr_status"] == "none"
