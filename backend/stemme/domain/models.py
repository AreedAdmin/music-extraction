"""Domain objects — the plain-Python entities the app reasons about (docs/06).

These are deliberately framework-free: no FastAPI, no SQLAlchemy, no Pydantic.
Repositories (Phase 2) map DB rows <-> these; API schemas map these <-> JSON.
Keeping the domain at the center keeps storage and transport swappable.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from stemme.domain.enums import SongSource, SongStatus, StemType


@dataclass
class Stem:
    stem_type: StemType
    storage_key: str
    format: str
    size_bytes: int | None = None
    sample_rate: int | None = None
    # Signed URLs are minted at read time, never persisted on the entity.
    url: str | None = None


@dataclass
class Song:
    song_id: str
    fingerprint: str
    source_key: str
    source: SongSource
    status: SongStatus = SongStatus.QUEUED
    title: str | None = None
    artist: str | None = None
    duration_sec: float | None = None
    sample_rate: int | None = None
    owner_id: str | None = None
    stems: list[Stem] = field(default_factory=list)

    @property
    def is_ready(self) -> bool:
        return self.status == SongStatus.READY and len(self.stems) == 6


@dataclass
class SeparationJob:
    job_id: str
    song_id: str
    model_name: str = "htdemucs_6s"
    status: SongStatus = SongStatus.QUEUED
    progress: float = 0.0
    attempts: int = 0
    error: str | None = None
