# 06 — Data Model & Object Design

This document covers the **class/object design for songs** (and stems and jobs): the
domain entities, how they are initialized, their lifecycle, and how they map to the
three representations every entity has in a Python service:

```
   API boundary            Domain logic              Database
 ┌───────────────┐      ┌────────────────┐      ┌─────────────┐
 │ Pydantic       │ ───▶ │ Domain objects │ ───▶ │ ORM models  │
 │ (request/resp) │      │ (Song, Stem…)  │      │ (SQLModel)  │
 └───────────────┘      └────────────────┘      └─────────────┘
```

Keeping these separate (rather than one mega-class) avoids leaking DB concerns into the
API and lets each evolve independently.

---

## 1. Enums — the vocabulary

```python
# stemme/domain/enums.py
from enum import Enum

class StemType(str, Enum):
    VOCALS = "vocals"
    DRUMS  = "drums"
    BASS   = "bass"
    GUITAR = "guitar"
    PIANO  = "piano"
    OTHER  = "other"

    @classmethod
    def six_stem_set(cls) -> tuple["StemType", ...]:
        return (cls.VOCALS, cls.DRUMS, cls.BASS, cls.GUITAR, cls.PIANO, cls.OTHER)

class SongStatus(str, Enum):
    QUEUED     = "queued"
    PROCESSING = "processing"
    READY      = "ready"
    FAILED     = "failed"

class SongSource(str, Enum):
    UPLOAD  = "upload"
    LIBRARY = "library"
```

Using a `str`-backed enum means these serialize cleanly to JSON and store as text in
Postgres while staying type-safe in code.

## 2. The `Song` domain object — initialization patterns

A `Song` should be constructed through **explicit factory classmethods**, not a bare
constructor, because the two ingestion paths (upload vs library) populate it
differently and we want fingerprinting to happen consistently.

```python
# stemme/domain/song.py
from __future__ import annotations
from dataclasses import dataclass, field
from datetime import datetime
import hashlib

from stemme.domain.enums import SongStatus, SongSource, StemType
from stemme.domain.stem import Stem

@dataclass
class Song:
    id: str
    fingerprint: str
    source_key: str                 # object-storage key of original audio
    source: SongSource
    status: SongStatus = SongStatus.QUEUED
    title: str | None = None
    artist: str | None = None
    duration_sec: float | None = None
    sample_rate: int | None = None
    channels: int | None = None
    owner_id: str | None = None
    stems: list[Stem] = field(default_factory=list)
    created_at: datetime | None = None

    # ---- factory: a brand-new upload ----
    @classmethod
    def from_upload(cls, *, audio_bytes: bytes, source_key: str,
                    owner_id: str, title: str | None = None,
                    artist: str | None = None) -> "Song":
        return cls(
            id=_new_uuid(),
            fingerprint=cls.compute_fingerprint(audio_bytes),
            source_key=source_key,
            source=SongSource.UPLOAD,
            owner_id=owner_id,
            title=title,
            artist=artist,
        )

    # ---- factory: rehydrate from a DB row ----
    @classmethod
    def from_row(cls, row: dict, stems: list[Stem] | None = None) -> "Song":
        return cls(
            id=str(row["id"]),
            fingerprint=row["fingerprint"],
            source_key=row["source_key"],
            source=SongSource(row["source"]),
            status=SongStatus(row["status"]),
            title=row.get("title"),
            artist=row.get("artist"),
            duration_sec=row.get("duration_sec"),
            sample_rate=row.get("sample_rate"),
            channels=row.get("channels"),
            owner_id=row.get("owner_id"),
            stems=stems or [],
            created_at=row.get("created_at"),
        )

    # ---- behavior lives on the object ----
    @staticmethod
    def compute_fingerprint(audio_bytes: bytes) -> str:
        return hashlib.sha256(audio_bytes).hexdigest()

    @property
    def is_ready(self) -> bool:
        return self.status == SongStatus.READY and len(self.stems) == 6

    def stem(self, stem_type: StemType) -> Stem | None:
        return next((s for s in self.stems if s.stem_type == stem_type), None)

    def expected_stems(self) -> tuple[StemType, ...]:
        return StemType.six_stem_set()

    def to_manifest(self) -> dict:
        """The exact shape cached in Redis and returned to the player."""
        return {
            "song_id": self.id,
            "status": self.status.value,
            "title": self.title,
            "artist": self.artist,
            "duration_sec": self.duration_sec,
            "stems": [s.to_manifest() for s in self.stems],
        }
```

**Why factory classmethods over `__init__` everywhere:**
- `from_upload` guarantees a fingerprint is computed every time (the dedup contract).
- `from_row` is the single rehydration path from Postgres.
- The bare `__init__` stays simple/dumb; all the "how do I come into existence" logic is
  named and discoverable.

## 3. The `Stem` object

```python
# stemme/domain/stem.py
from dataclasses import dataclass
from stemme.domain.enums import StemType

@dataclass
class Stem:
    id: str
    song_id: str
    stem_type: StemType
    storage_key: str
    format: str                 # 'flac' | 'mp3' | 'opus'
    size_bytes: int | None = None
    sample_rate: int | None = None
    # URLs are NOT stored on the object — they are minted/cached at read time
    url: str | None = None      # populated transiently by the API for responses

    @classmethod
    def build(cls, song_id: str, stem_type: StemType, storage_key: str,
              fmt: str, size_bytes: int, sample_rate: int) -> "Stem":
        return cls(id=_new_uuid(), song_id=song_id, stem_type=stem_type,
                   storage_key=storage_key, format=fmt,
                   size_bytes=size_bytes, sample_rate=sample_rate)

    def to_manifest(self) -> dict:
        return {
            "type": self.stem_type.value,
            "storage_key": self.storage_key,
            "format": self.format,
            "url": self.url,           # filled in by the API just before responding
        }
```

> **Design choice:** signed URLs are **not** persisted on the `Stem` — they expire. The
> object stores the durable `storage_key`; the API attaches a freshly minted/cached URL
> only when building a response. This keeps the domain object free of volatile state.

## 4. The `SeparationJob` object & state machine

```python
# stemme/domain/job.py
from dataclasses import dataclass
from stemme.domain.enums import SongStatus   # reuse the same status vocabulary

@dataclass
class SeparationJob:
    id: str
    song_id: str
    model_name: str = "htdemucs_6s"
    status: SongStatus = SongStatus.QUEUED
    progress: float = 0.0           # 0..1
    attempts: int = 0
    error: str | None = None

    def start(self) -> None:
        self.status = SongStatus.PROCESSING
        self.attempts += 1

    def advance(self, fraction: float) -> None:
        self.progress = min(1.0, fraction)

    def complete(self) -> None:
        self.status = SongStatus.READY
        self.progress = 1.0

    def fail(self, error: str) -> None:
        self.status = SongStatus.FAILED
        self.error = error
```

The valid transitions mirror the diagram in
[03-inference-pipeline.md](03-inference-pipeline.md#5-job-state-machine).

## 5. API schemas (Pydantic) — the boundary types

Keep these **separate** from domain objects so the wire format can change without
touching domain logic.

```python
# stemme/api/schemas.py
from pydantic import BaseModel
from stemme.domain.enums import SongStatus

class StemOut(BaseModel):
    type: str
    url: str | None
    format: str

class SongOut(BaseModel):
    song_id: str
    status: SongStatus
    title: str | None
    artist: str | None
    duration_sec: float | None
    stems: list[StemOut]

class UploadAccepted(BaseModel):
    song_id: str
    job_id: str
    status: SongStatus

class SearchResult(BaseModel):
    song_id: str
    title: str | None
    artist: str | None
    has_stems: bool
```

## 6. Persistence mapping (ORM)

Use **SQLModel** (Pydantic + SQLAlchemy) or plain SQLAlchemy for the tables in
[04-storage-layer.md](04-storage-layer.md), accessed through **repository** objects so
the rest of the app never writes SQL inline:

```python
# stemme/repositories/song_repo.py  (interface sketch)
class SongRepository(Protocol):
    def get(self, song_id: str) -> Song | None: ...
    def find_by_fingerprint(self, fp: str) -> Song | None: ...
    def create(self, song: Song) -> Song: ...
    def mark_ready(self, song_id: str) -> None: ...
    def search(self, query: str, limit: int, offset: int) -> list[Song]: ...
```

The repository returns **domain objects** (`Song`, `Stem`), not ORM rows — the rest of
the code depends on the domain, never on the database library. (Same pattern as the
storage interface in [04](04-storage-layer.md) and the model wrapper in [02](02-model-layer.md).)

## 7. Object lifecycle (putting it together)

```
from_upload()  → Song(status=QUEUED)        # API, fingerprint computed here
   │ persist + enqueue
   ▼
SeparationJob.start()  → Song.status=PROCESSING
   │ worker runs Demucs, builds 6 Stem objects
   ▼
Stem.build() × 6  → stored, rows written
   │
   ▼
Song.mark_ready()  → status=READY, is_ready == True
   │ cache.warm_manifest(song)  → Redis manifest + dedup
   ▼
from_row()/get()  → rehydrated on every future fast-path read
```

## 8. Why this structure

- **Three representations, one domain.** Pydantic at the edge, domain objects in the
  middle, ORM at the bottom — each layer can change independently.
- **Behavior on the object.** `is_ready`, `compute_fingerprint`, `to_manifest` live on
  `Song`, so business rules aren't scattered across services.
- **Factories make construction intentional.** `from_upload` / `from_row` encode the two
  legitimate ways a `Song` is born.
- **Volatile data stays off the entity.** Signed URLs are attached only when responding.
- **Interfaces everywhere** (repositories, storage, separator) keep vendors and the ML
  model swappable.
