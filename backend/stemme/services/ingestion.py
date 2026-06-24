"""Ingestion service (Phase 3): take an uploaded file and register a song.

Flow: fingerprint → dedup → store source audio → create a 'queued' song row.
Separation is NOT started here — the user triggers it explicitly later
("Split This" → POST /songs/{id}/separate, Phase 4).
"""
import hashlib
import uuid
from pathlib import Path

from sqlalchemy.orm import Session

from stemme.api.schemas import UploadAccepted
from stemme.cache.cache import get_cache
from stemme.domain.enums import SongSource, SongStatus
from stemme.domain.models import Song
from stemme.repositories.sql import SQLSongRepository
from stemme.storage import get_storage


def fingerprint(data: bytes) -> str:
    """Content hash — identical bytes dedup to the same song (docs/03 §2.3)."""
    return hashlib.sha256(data).hexdigest()


def _pretty_title(filename: str) -> str:
    stem = Path(filename).stem.replace("_", " ").replace("-", " ").strip()
    return stem or "Untitled upload"


def upload_song(
    db: Session, *, data: bytes, filename: str, content_type: str | None, owner_id: str | None = None
) -> UploadAccepted:
    repo = SQLSongRepository(db)

    fp = fingerprint(data)
    existing = repo.find_by_fingerprint(fp)
    if existing is not None:
        # Run-once: identical track already ingested — no new row, no job.
        return UploadAccepted(
            song_id=existing.song_id, job_id="-", status=existing.status, deduped=True
        )

    song_id = uuid.uuid4().hex
    ext = Path(filename).suffix.lower() or ".bin"
    source_key = f"sources/{song_id}{ext}"
    get_storage().put_bytes(source_key, data, content_type or "application/octet-stream")

    song = Song(
        song_id=song_id,
        fingerprint=fp,
        source_key=source_key,
        source=SongSource.UPLOAD,
        status=SongStatus.QUEUED,
        title=_pretty_title(filename),
        owner_id=owner_id,
    )
    repo.create(song)
    get_cache().set_dedup(fp, song_id)  # warm dedup index for future uploads

    return UploadAccepted(song_id=song_id, job_id="-", status=SongStatus.QUEUED, deduped=False)
