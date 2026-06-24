"""Separation service (Phase 4): trigger + observe separation jobs.

`separate` is idempotent (docs/03 §2.4): if the song is already ready it returns a
ready/dedup result; if a job is already in flight it returns that job; otherwise it
creates a queued job and enqueues it.
"""
import uuid

from sqlalchemy.orm import Session

from stemme.api.schemas import JobStateOut, UploadAccepted
from stemme.config import get_settings
from stemme.domain.enums import SongStatus
from stemme.domain.models import SeparationJob
from stemme.repositories.sql import SQLJobRepository, SQLSongRepository
from stemme.worker.queue import enqueue_separation


def separate(db: Session, song_id: str) -> UploadAccepted | None:
    songs = SQLSongRepository(db)
    jobs = SQLJobRepository(db)

    song = songs.get(song_id)
    if song is None:
        return None
    if song.status == SongStatus.READY:
        return UploadAccepted(song_id=song_id, job_id="-", status=SongStatus.READY, deduped=True)

    active = jobs.active_for_song(song_id)
    if active is not None:
        return UploadAccepted(song_id=song_id, job_id=active.job_id, status=active.status)

    job = SeparationJob(
        job_id=uuid.uuid4().hex,
        song_id=song_id,
        model_name=get_settings().separation_model,
        status=SongStatus.QUEUED,
    )
    jobs.create(job)
    enqueue_separation(song_id, job.job_id)
    return UploadAccepted(song_id=song_id, job_id=job.job_id, status=SongStatus.QUEUED)


def get_job(db: Session, job_id: str) -> JobStateOut | None:
    job = SQLJobRepository(db).get(job_id)
    if job is None:
        return None
    return JobStateOut(
        job_id=job.job_id, status=job.status, progress=job.progress, error=job.error
    )
