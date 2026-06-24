# StemMe — Design Documentation

> A platform for **6-stem source separation** of music: a user uploads or searches
> for a song, StemMe extracts six instrument stems (vocals, drums, bass, guitar,
> piano, other), caches them in a fast layer, and serves them back through a
> browser-based multitrack player.

This directory is the **design source of truth**. It is written to be reviewed and
iterated on *before* heavy implementation. Each document covers one architectural
layer: what it does, why it is designed that way, and how to implement it in Python.

---

## 1. Vision

StemMe turns any track into its constituent layers on demand.

```
        ┌──────────────────────────────────────────────────────────────┐
        │  "I want the isolated vocals + drums from this song."          │
        └──────────────────────────────────────────────────────────────┘
                 │  upload a file        │  search the library
                 ▼                       ▼
        ┌──────────────────────────────────────────────────────────────┐
        │  StemMe: separate once, cache forever, stream instantly.       │
        └──────────────────────────────────────────────────────────────┘
```

The product promise is **"separate once, serve fast forever"**: the expensive ML
inference runs at most once per unique track; every subsequent request is a fast
read from cache or object storage.

## 2. Core capabilities

| # | Capability | Layer that owns it |
|---|------------|--------------------|
| 1 | Upload a song **or** search the existing library | UI + API |
| 2 | Deduplicate (don't re-separate a track we already processed) | Cache + Data model |
| 3 | Run 6-stem separation with a pretrained model | Model + Inference pipeline |
| 4 | Store stems durably (object storage) + metadata (Postgres) | Storage |
| 5 | Serve hot stems from a fast memory/edge layer | Cache |
| 6 | Play / mute / solo / download individual stems | UI |

## 3. Technology stack (proposed)

| Concern | Choice | Notes |
|---------|--------|-------|
| Language | **Python 3.11+** | Backend, ML, workers |
| Model | **Hybrid Transformer Demucs (`htdemucs_6s`)** | The only mainstream *pretrained* 6-stem model — see [02-model-layer.md](02-model-layer.md) |
| ML runtime | **PyTorch + torchaudio** | Demucs is built on these |
| API | **FastAPI** | Async, typed, OpenAPI out of the box |
| Worker / queue | **Celery (or RQ) + Redis** | Decouple slow GPU inference from the API |
| Database | **Supabase Postgres** | Relational metadata, Auth, RLS |
| Object storage | **Supabase Storage (S3-compatible)** → **Cloudflare R2** | Migration documented in [04-storage-layer.md](04-storage-layer.md) |
| Cache | **Redis** + CDN | Manifests, signed URLs, job status, dedup index |
| UI | **FastAPI/Jinja+HTMX or Gradio (MVP) → Next.js (prod)** + `wavesurfer.js` | See [08-ui-design.md](08-ui-design.md) |

> **Why R2 later, not now:** Cloudflare R2 has **zero egress fees**, which matters a
> lot when serving large audio files repeatedly. We start on Supabase Storage for
> velocity (one vendor, integrated auth) and migrate once egress cost or CDN needs
> justify it. The storage layer is built behind an interface so the swap is cheap.

## 4. High-level architecture

```
                       ┌─────────────────────────────┐
                       │            Browser           │
                       │  search · upload · player    │
                       └───────────────┬─────────────┘
                                       │ HTTPS / JWT
                                       ▼
                       ┌─────────────────────────────┐
                       │     FastAPI (stateless)      │
                       │  auth · search · enqueue ·   │
                       │  status · signed URLs        │
                       └───┬──────────┬───────────┬──┘
                           │          │           │
              cache-aside  │          │ enqueue   │ metadata
                           ▼          ▼           ▼
                   ┌───────────┐ ┌──────────┐ ┌──────────────┐
                   │   Redis   │ │  Queue   │ │   Supabase   │
                   │  (cache + │ │ (broker) │ │   Postgres   │
                   │  dedup +  │ └────┬─────┘ └──────────────┘
                   │  status)  │      │
                   └───────────┘      ▼
                                ┌──────────────┐      ┌──────────────────┐
                                │  GPU Worker  │─────▶│  Object Storage  │
                                │  Demucs 6s   │ put  │ Supabase → R2    │
                                └──────────────┘      └────────┬─────────┘
                                                               │ signed URL / CDN
                                                               ▼
                                                          Browser player
```

Detailed layer breakdown: [01-architecture.md](01-architecture.md).

## 5. The two request flows (mental model)

**Fast path — stems already exist (cache/storage hit):**

```
user requests song  →  API checks Redis dedup index by fingerprint
                    →  HIT: return cached stem manifest + signed CDN URLs
                    →  player streams stems  (no GPU, sub-second)
```

**Slow path — first time we see this track (miss):**

```
user uploads/selects song  →  fingerprint → MISS
                           →  API enqueues SeparationJob, returns job id
                           →  GPU worker runs Demucs htdemucs_6s
                           →  uploads 6 stems to object storage
                           →  writes metadata to Postgres
                           →  warms Redis cache
                           →  UI (polling/SSE) flips to "ready", player loads
```

These two flows are the spine of the system. Every layer exists to make the fast
path fast and the slow path reliable and run-once.

## 6. Document index

| Doc | Layer | What you'll find |
|-----|-------|------------------|
| [01-architecture.md](01-architecture.md) | System | Layers, responsibilities, data + sequence flows, deployment topology, scaling |
| [02-model-layer.md](02-model-layer.md) | Model | **CNN vs Transformer**, why Hybrid Transformer Demucs, 6-stem specifics, alternatives, hardware, licensing |
| [03-inference-pipeline.md](03-inference-pipeline.md) | Inference | Decode → fingerprint → queue → chunked inference → encode → upload; idempotency, retries, progress |
| [04-storage-layer.md](04-storage-layer.md) | Storage | Postgres schema (DDL), bucket layout, **storage abstraction**, Supabase → R2 migration plan |
| [05-cache-layer.md](05-cache-layer.md) | Cache | Cache-aside, key design, what (not) to cache, TTLs, invalidation, CDN, dedup index |
| [06-data-model.md](06-data-model.md) | Data | **Class/object design for songs**: `Song`, `Stem`, `SeparationJob`; init patterns, enums, Pydantic + ORM |
| [07-api-layer.md](07-api-layer.md) | API | FastAPI endpoints, auth, schemas, async patterns, progress streaming |
| [08-ui-design.md](08-ui-design.md) | UI | Screens, flows, the multitrack stem player, tech choice, states, wireframes |
| [09-roadmap-and-open-questions.md](09-roadmap-and-open-questions.md) | Plan | Phased delivery, R2 migration trigger, **legal/copyright**, cost model, open decisions |

## 7. Glossary

- **Stem** — an isolated instrument track separated from a mixed recording.
- **6-stem** — vocals, drums, bass, guitar, piano, **other** (everything else).
- **Source separation** — the ML task of splitting a mixed waveform into stems.
- **Fingerprint** — a stable identifier for an audio track used for dedup (hash or acoustic fingerprint).
- **Manifest** — the JSON record listing a song's stems and their storage locations.
- **Cache-aside** — read cache first; on miss, read source of truth and populate cache.
- **Cold/warm start** — whether the model is already loaded in GPU memory.

> **Status:** Draft v0.1 — for review. Open decisions are tracked in
> [09-roadmap-and-open-questions.md](09-roadmap-and-open-questions.md#open-decisions).
