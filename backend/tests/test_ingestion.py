"""Phase 3: upload registers a queued song; identical bytes dedup."""
from fastapi.testclient import TestClient

from stemme.db import init_db
from stemme.main import app

client = TestClient(app)


def setup_module():
    init_db()


def _upload(data: bytes, name: str = "my track.wav"):
    return client.post("/songs", files={"file": (name, data, "audio/wav")})


def test_upload_creates_queued_song():
    res = _upload(b"RIFFfake-wav-bytes-AAAA", "Sunset Drive.wav")
    assert res.status_code == 202
    body = res.json()
    assert body["status"] == "queued"
    assert body["deduped"] is False
    assert body["songId"]

    # The new song is fetchable, queued, with a preview URL and no stems yet.
    song = client.get(f"/songs/{body['songId']}").json()
    assert song["status"] == "queued"
    assert song["stems"] == []
    assert song["originalUrl"].startswith("http")
    assert song["title"] == "Sunset Drive"


def test_identical_upload_dedups():
    data = b"the-very-same-bytes-1234"
    first = _upload(data, "a.wav").json()
    second = _upload(data, "different-name.wav").json()
    assert second["deduped"] is True
    assert second["songId"] == first["songId"]


def test_rejects_non_audio():
    res = client.post("/songs", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert res.status_code == 400


def test_rejects_empty():
    res = client.post("/songs", files={"file": ("x.wav", b"", "audio/wav")})
    assert res.status_code == 400
