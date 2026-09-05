"""The separation job (docs/03). Pure and ID-driven so the SAME function runs
whether it's invoked in a dev background thread or by an RQ worker process.

Steps: mark processing → download source → run Demucs → encode + upload 6 stems
→ write stem rows → mark song ready → invalidate the stale (stem-less) manifest.
Progress is written to the job row at milestones so /jobs/{id} and the SSE stream
can report it.
"""
import io
from pathlib import Path
from tempfile import TemporaryDirectory

from stemme.cache.cache import get_cache
from stemme.db import get_sessionmaker
from stemme.domain.enums import StemType
from stemme.repositories.sql import SQLJobRepository, SQLSongRepository
from stemme.storage import get_storage


def run_separation(song_id: str, job_id: str) -> None:
    db = get_sessionmaker()()
    jobs = SQLJobRepository(db)
    try:
        import soundfile as sf

        import stemme.ml as ml  # late import: only load torch/demucs when a job runs

        songs = SQLSongRepository(db)
        storage = get_storage()
        jobs.set_progress(job_id, "processing", 0.05)
        song = songs.get(song_id)
        if song is None:
            raise RuntimeError(f"song not found: {song_id}")

        with TemporaryDirectory() as tmp:
            src = Path(tmp) / f"source{Path(song.source_key).suffix or '.wav'}"
            storage.download_to_path(song.source_key, src)
            jobs.set_progress(job_id, "processing", 0.1)

            result = ml.get_separator().separate(src)
            jobs.set_progress(job_id, "processing", 0.7)

            total = len(result.stems)
            for i, (name, audio) in enumerate(result.stems.items()):
                buf = io.BytesIO()
                sf.write(buf, audio, result.sample_rate, format="WAV")
                key = f"stems/{song_id}/{name}.wav"
                storage.put_bytes(key, buf.getvalue(), "audio/wav")
                songs.add_stem(song_id, StemType(name), key, "wav", result.sample_rate)
                jobs.set_progress(job_id, "processing", 0.7 + 0.3 * ((i + 1) / total))

        songs.mark_ready(song_id)
        jobs.set_progress(job_id, "ready", 1.0)
        # The manifest cached while the song was 'queued' has no stems — drop it
        # so the next read rebuilds from the now-ready DB row.
        get_cache().invalidate_manifest(song_id)
    except Exception as exc:  # noqa: BLE001 — record + re-raise for the queue
        jobs.fail(job_id, str(exc))
        raise
    finally:
        db.close()
