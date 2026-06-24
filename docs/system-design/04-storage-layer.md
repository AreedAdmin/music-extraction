# 04 — Storage Layer

Two kinds of state live here:

1. **Metadata** — small, relational, queryable → **Supabase Postgres** (source of truth).
2. **Stem blobs** — large binary audio → **object storage**: **Supabase Storage now,
   Cloudflare R2 later**.

This document covers the schema, the bucket layout, the **storage abstraction** that
makes the R2 migration cheap, and the migration plan itself.

---

## 1. What goes where

| Data | Store | Why |
|------|-------|-----|
| Songs, stems, jobs, users | Postgres | Relational, searchable, transactional, RLS |
| Source audio + 6 stem files | Object storage | Large blobs, served via signed URLs/CDN |
| Manifests, signed URLs, status, dedup index | Redis ([05](05-cache-layer.md)) | Hot, transient, derived |

> **Principle:** Postgres holds *truth about* stems (where they are, how big, what
> format). Object storage holds the *bytes*. The cache holds *fast copies of derived
> answers*. Never put audio bytes in Postgres or Redis.

## 2. Postgres schema

```sql
-- Songs: one row per unique track (deduped by fingerprint)
create table songs (
    id              uuid primary key default gen_random_uuid(),
    title           text,
    artist          text,
    duration_sec    numeric,
    sample_rate     int,
    channels        int,
    fingerprint     text not null unique,        -- dedup key (content hash)
    source_key      text not null,               -- object-storage key of original audio
    source          text not null,               -- 'upload' | 'library'
    status          text not null default 'queued',  -- queued|processing|ready|failed
    owner_id        uuid references auth.users,  -- Supabase Auth user
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);
create index on songs (status);
create index on songs using gin (to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(artist,'')));

-- Stems: six rows per ready song
create table stems (
    id              uuid primary key default gen_random_uuid(),
    song_id         uuid not null references songs(id) on delete cascade,
    stem_type       text not null,               -- vocals|drums|bass|guitar|piano|other
    storage_key     text not null,               -- e.g. stems/{song_id}/vocals.flac
    format          text not null,               -- flac|mp3|opus
    size_bytes      bigint,
    sample_rate     int,
    created_at      timestamptz not null default now(),
    unique (song_id, stem_type, format)
);
create index on stems (song_id);

-- Separation jobs: lifecycle + progress for the slow path
create table separation_jobs (
    id              uuid primary key default gen_random_uuid(),
    song_id         uuid not null references songs(id) on delete cascade,
    model_name      text not null default 'htdemucs_6s',
    status          text not null default 'queued',   -- queued|processing|ready|failed
    progress        numeric not null default 0,       -- 0..1
    error           text,
    attempts        int not null default 0,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);
create index on separation_jobs (song_id);
create index on separation_jobs (status);
```

**Row-Level Security (RLS):** enable RLS on `songs`/`stems` so users see their own
uploads (and any public/library tracks). Service-role workers bypass RLS. Define this
in Supabase migrations.

## 3. Object storage layout

Deterministic, human-readable keys (so the worker is idempotent and debugging is easy):

```
bucket: stemme-audio
├── uploads/{uuid}.{ext}                  # raw user uploads (staging)
├── sources/{song_id}.{ext}               # canonical source audio per song
└── stems/{song_id}/
        ├── vocals.flac     vocals.mp3
        ├── drums.flac      drums.mp3
        ├── bass.flac       bass.mp3
        ├── guitar.flac     guitar.mp3
        ├── piano.flac      piano.mp3
        └── other.flac      other.mp3
```

- **Private bucket** by default; access is via **time-limited signed URLs** minted by
  the API (and cached — see [05](05-cache-layer.md)).
- Store both a streaming format (mp3/opus) and optional lossless (flac) per stem; the
  player streams the small one, downloads use the lossless one.

## 4. The storage abstraction (key to the R2 migration)

Both Supabase Storage and Cloudflare R2 are **S3-compatible**, so we program against a
single interface and select the backend by config.

```python
# stemme/storage/base.py
from pathlib import Path
from typing import Protocol
import torch

class ObjectStorage(Protocol):
    def put_audio(self, key: str, audio: torch.Tensor, sample_rate: int, fmt: str) -> None: ...
    def put_file(self, key: str, local_path: Path, content_type: str) -> None: ...
    def download_to_scratch(self, key: str) -> Path: ...
    def signed_url(self, key: str, expires_in: int = 3600) -> str: ...
    def exists(self, key: str) -> bool: ...
    def delete(self, key: str) -> None: ...
```

```python
# stemme/storage/__init__.py
from stemme.config import settings
from stemme.storage.supabase_storage import SupabaseStorage
from stemme.storage.r2_storage import R2Storage

def get_storage() -> "ObjectStorage":
    return {"supabase": SupabaseStorage, "r2": R2Storage}[settings.STORAGE_BACKEND]()
```

Because **both backends speak S3**, both implementations can share a `boto3`/`aioboto3`
core and differ only in endpoint + credentials. Flipping `STORAGE_BACKEND=r2` (after
backfill) is the entire code-level migration.

## 5. Supabase Storage → Cloudflare R2 migration plan

**Why migrate at all:** R2 has **zero egress fees**. Audio is large and served
repeatedly; egress is the cost that grows with success. Supabase Storage is the right
*starting* point (integrated auth/RLS, one vendor, fast to ship).

**Migration trigger:** egress cost on Supabase becomes material, or we need finer CDN
control. Track the threshold in [09](09-roadmap-and-open-questions.md).

**Migration steps (zero-downtime):**

```
1. Stand up R2 bucket + credentials; implement R2Storage (S3 client, R2 endpoint).
2. DUAL-WRITE: workers write new stems to BOTH Supabase and R2 for a window.
3. BACKFILL: copy existing objects Supabase → R2 (server-side S3 copy / rclone),
   verify checksums. Keys are identical, so no DB changes needed.
4. CUTOVER READS: flip STORAGE_BACKEND=r2; signed URLs now come from R2 + CDN.
5. SOAK: monitor errors/latency/cache-hit; keep Supabase as fallback.
6. DECOMMISSION: stop dual-write, delete Supabase objects after a safety window.
```

Because storage keys are deterministic and identical across backends, the database and
manifests **do not change** — only where the bytes are fetched from. That is the payoff
of the abstraction in §4.

## 6. CDN

- Put a CDN in front of object storage so repeated stem reads are edge-cached. With R2,
  Cloudflare's CDN is the natural pairing (and the egress savings compound).
- Signed URLs + CDN: use signed URLs with reasonable TTLs; cache the *minting* of those
  URLs in Redis to avoid recomputing them per request ([05](05-cache-layer.md)).

## 7. Cost & retention notes

- **Storage size:** 6 stems × (stream + lossless) per song is the multiplier. Consider
  storing lossless only on demand, or expiring rarely-used lossless copies.
- **Lifecycle rules:** auto-delete `uploads/` staging objects after the source is
  canonicalized; consider tiering cold stems.
- **The real lever is dedup** (§ run-once): the cheapest stem is the one we never had
  to separate or store twice.
