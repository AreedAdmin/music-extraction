# 01 — System Architecture

This document describes how the layers fit together, who owns what, and how data
flows through the system. Layer-specific detail lives in the dedicated docs; this is
the map.

---

## 1. Layered view

StemMe is a **decoupled, queue-backed system**. The defining constraint is that
6-stem separation is a heavy, GPU-bound, multi-second-to-minute operation, while the
UI must feel instant. So we split the system into a **fast synchronous plane** (API +
cache) and a **slow asynchronous plane** (queue + GPU workers).

```
┌────────────────────────────────────────────────────────────────────────┐
│ L1  PRESENTATION   Browser UI — search, upload, multitrack player        │
├────────────────────────────────────────────────────────────────────────┤
│ L2  API            FastAPI — auth, validation, search, enqueue, status,  │
│                    signed-URL minting. Stateless & horizontally scalable │
├────────────────────────────────────────────────────────────────────────┤
│ L3  CACHE          Redis — dedup index, stem manifests, signed URLs,     │
│                    job status, search results. Plus CDN at the edge      │
├────────────────────────────────────────────────────────────────────────┤
│ L4  ORCHESTRATION  Queue/broker (Redis/Celery) — durable job handoff     │
├────────────────────────────────────────────────────────────────────────┤
│ L5  INFERENCE      GPU worker pool — Demucs htdemucs_6s separation        │
├────────────────────────────────────────────────────────────────────────┤
│ L6  PERSISTENCE    Supabase Postgres (metadata) +                        │
│                    Object storage (Supabase Storage → Cloudflare R2)     │
└────────────────────────────────────────────────────────────────────────┘
```

### Responsibilities per layer

| Layer | Owns | Must NOT do |
|-------|------|-------------|
| L1 Presentation | Rendering, playback, capturing intent | Business rules, holding secrets |
| L2 API | AuthN/Z, input validation, orchestration of reads/writes, enqueue | Run ML inference, block on long work |
| L3 Cache | Sub-second reads, dedup lookups, transient job state | Be the source of truth (it can be wiped) |
| L4 Orchestration | Durable, at-least-once job delivery, retries | Hold business state long-term |
| L5 Inference | Pure transformation: audio in → 6 stems out | Know about HTTP, auth, or the DB schema |
| L6 Persistence | Durable truth: metadata + stem blobs | Be on the hot read path uncached |

> **Design rule:** Each layer depends only on the layer directly below it through a
> narrow interface (a repository, a cache client, a queue client, a storage client, a
> separator service). This keeps the **Supabase Storage → R2** migration and any
> future model swap to a single-module change.

## 2. Component diagram

```mermaid
graph TD
    UI[Browser UI]
    API[FastAPI service]
    R[(Redis<br/>cache + dedup + status)]
    Q[[Job Queue / Broker]]
    W[GPU Worker<br/>Demucs htdemucs_6s]
    PG[(Supabase Postgres)]
    OS[(Object Storage<br/>Supabase → R2)]
    CDN{{CDN}}

    UI -->|JWT| API
    API -->|cache-aside| R
    API -->|metadata read/write| PG
    API -->|enqueue job| Q
    API -->|mint signed URL| OS
    Q --> W
    W -->|load model once| W
    W -->|put stems| OS
    W -->|write rows| PG
    W -->|warm cache| R
    OS --> CDN --> UI
```

## 3. Sequence — slow path (first separation)

```mermaid
sequenceDiagram
    participant U as Browser
    participant A as FastAPI
    participant R as Redis
    participant Q as Queue
    participant W as GPU Worker
    participant S as Object Storage
    participant D as Postgres

    U->>A: POST /songs (upload or select)
    A->>A: compute fingerprint
    A->>R: GET dedup:{fingerprint}
    R-->>A: MISS
    A->>D: INSERT song(status=queued)
    A->>Q: enqueue SeparationJob(song_id)
    A-->>U: 202 Accepted {job_id, song_id}
    Note over U,A: UI subscribes via SSE / polls status

    Q->>W: deliver job
    W->>S: GET source audio
    W->>W: decode → resample 44.1k → chunked Demucs inference
    W->>S: PUT 6 stems (vocals, drums, bass, guitar, piano, other)
    W->>D: INSERT stems + UPDATE song(status=ready)
    W->>R: SET dedup:{fingerprint}, SET manifest:{song_id}
    W-->>A: status=ready (via Redis / pub-sub)
    A-->>U: SSE "ready" + signed URLs
    U->>S: stream stems via CDN
```

## 4. Sequence — fast path (already separated)

```mermaid
sequenceDiagram
    participant U as Browser
    participant A as FastAPI
    participant R as Redis
    participant S as Object Storage

    U->>A: GET /songs/{id}/stems  (or search hit)
    A->>R: GET manifest:{song_id}
    R-->>A: HIT (stem keys + metadata)
    A->>A: mint/lookup signed URLs (cached)
    A-->>U: 200 {stems[], urls[]}
    U->>S: stream stems via CDN  (no GPU touched)
```

The contrast between these two diagrams is the whole point of the architecture: the
fast path never touches the queue, the worker, or the GPU.

## 5. Deployment topology

```
                         ┌────────────────────────────────────┐
                         │  Edge / CDN (Cloudflare)             │
                         └───────────────┬──────────────────────┘
                                         │
        ┌────────────────────────────────┼─────────────────────────────┐
        │  Container platform (ECS / Fly / Render / k8s)                 │
        │                                                                │
        │   ┌──────────────┐   ┌──────────────┐   ┌──────────────────┐   │
        │   │ FastAPI x N   │   │ FastAPI x N  │   │  Redis (managed) │   │
        │   │ (CPU, cheap)  │   │ (autoscale)  │   │                  │   │
        │   └──────────────┘   └──────────────┘   └──────────────────┘   │
        │                                                                │
        │   ┌────────────────────────────────────────────────────────┐  │
        │   │  GPU Worker pool (autoscale 0→N on queue depth)          │  │
        │   │  Demucs model loaded once per process                    │  │
        │   └────────────────────────────────────────────────────────┘  │
        └────────────────────────────────────────────────────────────────┘
              │                               │
              ▼                               ▼
     Supabase (Postgres + Auth)      Object storage (Supabase → R2)
```

Key topology decisions:

- **API and workers scale independently.** API pods are cheap CPU containers; workers
  are expensive GPU containers. Decoupling lets us run many API replicas and only a
  few (or zero, idle) GPU workers.
- **Workers can scale to zero** when the queue is empty and scale up on queue depth —
  GPU time is the dominant cost.
- **Redis and Postgres are managed/external**, never embedded in a stateless pod.
- Your org already runs **Python services on ECS** (see project notes); ECS + an
  SQS/Redis broker is a natural fit, but the design is platform-agnostic.

## 6. Cross-cutting concerns

| Concern | Approach | Detail in |
|---------|----------|-----------|
| AuthN/Z | Supabase Auth (JWT), Postgres Row-Level Security | [07-api-layer.md](07-api-layer.md) |
| Idempotency | Fingerprint-keyed dedup; jobs are run-once | [03](03-inference-pipeline.md), [05](05-cache-layer.md) |
| Observability | Structured logs, queue-depth + job-duration + cache-hit-rate metrics | [09](09-roadmap-and-open-questions.md) |
| Failure handling | Queue retries with backoff; `failed` job state surfaced to UI | [03-inference-pipeline.md](03-inference-pipeline.md) |
| Config | 12-factor env vars; storage backend selected by config flag | [04-storage-layer.md](04-storage-layer.md) |
| Cost control | Workers scale to zero; cache + dedup prevent recompute; R2 kills egress fees | [09](09-roadmap-and-open-questions.md) |

## 7. Why this shape (rationale)

1. **Run-once economics.** ML inference is the costly operation. Fingerprint-based
   dedup + cache means a popular song is separated exactly once, ever.
2. **Latency isolation.** Long jobs never block HTTP requests; the UI stays responsive
   and we avoid request timeouts.
3. **Independent scaling.** GPU is scarce/expensive; CPU API is cheap. Coupling them
   would force us to overpay for one to scale the other.
4. **Vendor portability.** Narrow interfaces over storage and the model mean the
   documented R2 migration and any future model upgrade (e.g. to a RoFormer-class
   model) are localized changes, not rewrites.
