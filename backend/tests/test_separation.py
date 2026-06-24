"""Phase 4 + 5: separation job lifecycle and SSE — without loading the real model.

We monkeypatch the separator (so no torch/Demucs) and run the task synchronously,
which exercises all the plumbing (job rows, stem writes, status, progress, SSE)
fast and deterministically. The REAL Demucs run is verified live, not in pytest.
"""
import uuid

import numpy as np
from fastapi.testclient import TestClient

import stemme.ml as ml
import stemme.services.separation as sep_service
from stemme.db import get_sessionmaker, init_db
from stemme.domain.enums import SongStatus
from stemme.domain.models import SeparationJob
from stemme.ml import SeparationResult
from stemme.main import app
from stemme.repositories.sql import SQLJobRepository
from stemme.worker.tasks import run_separation

client = TestClient(app)
_counter = 0


def setup_module():
    init_db()


def _make_queued_song() -> str:
    global _counter
    _counter += 1
    data = f"unique-upload-bytes-{_counter}".encode()
    res = client.post("/songs", files={"file": (f"track{_counter}.wav", data, "audio/wav")})
    return res.json()["songId"]


def _create_job(song_id: str) -> str:
    job_id = uuid.uuid4().hex
    db = get_sessionmaker()()
    try:
        SQLJobRepository(db).create(
            SeparationJob(job_id=job_id, song_id=song_id, status=SongStatus.QUEUED)
        )
    finally:
        db.close()
    return job_id


def test_separate_is_idempotent(monkeypatch):
    enqueued = []
    monkeypatch.setattr(sep_service, "enqueue_separation", lambda s, j: enqueued.append((s, j)))

    song_id = _make_queued_song()
    db = get_sessionmaker()()
    try:
        r1 = sep_service.separate(db, song_id)
        r2 = sep_service.separate(db, song_id)
    finally:
        db.close()

    assert r1.job_id != "-" and r1.status == SongStatus.QUEUED
    assert r2.job_id == r1.job_id  # re-attached to the in-flight job, not a new one
    assert len(enqueued) == 1


def test_run_separation_produces_six_stems(monkeypatch):
    def fake_get_separator():
        class _Fake:
            sample_rate = 44100

            def separate(self, _path):
                silence = np.zeros((4410, 2), dtype="float32")
                names = ["drums", "bass", "other", "vocals", "guitar", "piano"]
                return SeparationResult(44100, {n: silence for n in names})

        return _Fake()

    monkeypatch.setattr(ml, "get_separator", fake_get_separator)

    song_id = _make_queued_song()
    job_id = _create_job(song_id)

    run_separation(song_id, job_id)  # synchronous; fake separator → no torch

    song = client.get(f"/songs/{song_id}").json()
    assert song["status"] == "ready"
    assert len(song["stems"]) == 6
    assert all(s["url"].startswith("http") for s in song["stems"])

    job = client.get(f"/jobs/{job_id}").json()
    assert job["status"] == "ready"
    assert job["progress"] == 1.0


def test_get_job_404_for_unknown():
    assert client.get("/jobs/nope").status_code == 404


def test_sse_streams_terminal_event():
    song_id = _make_queued_song()
    job_id = _create_job(song_id)
    db = get_sessionmaker()()
    try:
        SQLJobRepository(db).set_progress(job_id, "ready", 1.0)
    finally:
        db.close()

    res = client.get(f"/jobs/{job_id}/events")
    assert res.status_code == 200
    assert "text/event-stream" in res.headers["content-type"]
    assert '"status": "ready"' in res.text
    assert '"progress": 1.0' in res.text
