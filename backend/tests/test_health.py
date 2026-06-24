"""Phase 1 smoke tests: the app boots and serves the expected contract surface."""
from fastapi.testclient import TestClient

from stemme.main import app

client = TestClient(app)


def test_health_ok():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert set(body["components"]) == {"database", "redis", "storage"}


def test_camelcase_serialization():
    # The OpenAPI schema should expose camelCase field names (frontend contract).
    schema = client.get("/openapi.json").json()
    song_out = schema["components"]["schemas"]["SongOut"]["properties"]
    assert "songId" in song_out and "durationSec" in song_out and "originalUrl" in song_out
