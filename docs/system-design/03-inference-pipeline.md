# 03 — Inference Pipeline

This document describes the **slow path**: everything that happens from "we have a new
track" to "six stems are stored and the cache is warm." It is the asynchronous,
GPU-bound spine of StemMe.

---

## 1. Pipeline stages

```
 ingest → decode → fingerprint → dedup check → ENQUEUE
                                        │
                                        ▼ (worker picks up)
 load source → preprocess → chunked Demucs inference → post-process
        → encode stems → upload to object storage → write metadata
        → warm cache → mark ready → notify UI
```

Each stage is small, testable, and (where it matters) **idempotent**. The expensive
stage — inference — is reached only after the dedup check confirms this is a genuinely
new track.

## 2. Stage detail

### 2.1 Ingest
Two entry points (see [07-api-layer.md](07-api-layer.md)):
- **Upload:** user sends an audio file (mp3/wav/flac/m4a). API streams it to a staging
  area in object storage (`uploads/{uuid}`), never holding the whole file in memory.
- **Search/select:** user picks a track already in the library. If stems exist this is
  the *fast path* and never enters this pipeline; if the track exists but has no stems
  yet, we enqueue separation against its stored source.

### 2.2 Decode & validate
- Probe the file (duration, channels, sample rate, codec) before doing real work.
- Reject/flag: unsupported codecs, zero-length, absurdly long files (cap, e.g. 12 min),
  corrupt headers.
- Decode to PCM via `torchaudio`/`ffmpeg`.

### 2.3 Fingerprint (dedup key)
Compute a stable identifier so we never separate the same track twice. Two tiers:

| Tier | Method | Catches |
|------|--------|---------|
| **Exact** | SHA-256 of decoded PCM (or of the normalized file bytes) | The identical file uploaded again |
| **Acoustic** (optional, later) | Chromaprint/AcoustID fingerprint | The *same song* from a different file/encoding |

Start with the exact content hash; add acoustic fingerprinting later if duplicate
near-identical uploads become common. The fingerprint is the key for the Redis dedup
index ([05-cache-layer.md](05-cache-layer.md)) and a unique column in `songs`.

### 2.4 Dedup check (the run-once gate)
```python
existing = song_repo.find_by_fingerprint(fp)
if existing and existing.status == "ready":
    return existing            # fast path — no job enqueued
job = job_repo.create(song_id=song.id, model="htdemucs_6s")
queue.enqueue("separate_song", song.id, job.id)
```
This single check is what makes the economics work (§ run-once in
[01-architecture.md](01-architecture.md)).

### 2.5 Enqueue
The API enqueues a durable job and returns `202 Accepted {job_id, song_id}`
immediately. The job payload is **just IDs** — never the audio bytes. The worker reads
the source from storage. This keeps the broker light and jobs replayable.

### 2.6 Worker: preprocess → infer → post-process
On the GPU worker (model already resident — see [02 §6](02-model-layer.md#6-integration-into-the-python-stack)):
1. Download source from object storage to local scratch.
2. Preprocess: downmix/upmix to stereo, resample to 44.1 kHz, normalize.
3. **Chunked inference**: `apply_model(..., segment=S, overlap=0.25)` splits long audio
   into overlapping windows, separates each, and crossfades them back together. This
   bounds VRAM and lets us report progress per chunk.
4. Post-process: denormalize, peak-limit to avoid clipping.

### 2.7 Encode stems
- Default delivery format: **compressed for streaming** (e.g. AAC/Opus/MP3) + optional
  **lossless** (FLAC/WAV) for download. Storing both lets the player stream cheaply
  while power users download lossless.
- 6 stems × (stream + optional lossless) — decide the matrix in [09](09-roadmap-and-open-questions.md).

### 2.8 Upload to object storage
- Write each stem under a deterministic key:
  `stems/{song_id}/{stem_name}.{ext}` (layout in [04-storage-layer.md](04-storage-layer.md)).
- Use the **storage interface**, never a vendor SDK directly, so Supabase→R2 is a swap.

### 2.9 Persist metadata
In a single transaction: insert `stems` rows, update `songs.status = ready`, set
durations/sizes. Postgres is the source of truth; the cache is derived from it.

### 2.10 Warm cache & notify
- `SET manifest:{song_id}`, `SET dedup:{fingerprint}` in Redis.
- Flip job status to `ready` (and publish on a channel for SSE/WebSocket).
- The UI, which was polling/subscribed, loads the player.

## 3. Job queue choice

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **Celery + Redis** | Mature, retries, scheduling, monitoring (Flower) | Heavier config | ✅ Default |
| **RQ + Redis** | Dead simple, Pythonic | Fewer features | Good for MVP |
| **Cloud-native (SQS/Cloud Tasks)** | Fully managed, scale-to-zero friendly | Vendor coupling | Good fit if on ECS |

Recommendation: **RQ for the MVP** (least ceremony), **Celery or a managed queue for
production**. The worker code is the same shape either way — keep the job function pure
and ID-driven so the broker is replaceable.

## 4. Idempotency, retries, failure

- **Idempotent by design:** job keyed by `song_id`; re-running overwrites the same
  deterministic storage keys and upserts the same rows. A duplicate delivery (queues
  are at-least-once) is harmless.
- **Retries:** transient failures (download blip, OOM) retry with exponential backoff,
  capped (e.g. 3 attempts). Lower the `segment` size on OOM retry.
- **Terminal failure:** after max retries, set `job.status = failed` with an error
  category; surface a friendly message + "retry" affordance in the UI. Never leave a
  song stuck in `processing`.
- **Orphan cleanup:** a periodic sweep re-queues jobs stuck in `processing` past a
  timeout (worker died mid-job).

## 5. Job state machine

```
        ┌────────┐   enqueue   ┌──────────┐  worker picks up  ┌────────────┐
        │ queued │ ──────────▶ │ queued   │ ────────────────▶ │ processing │
        └────────┘             └──────────┘                   └─────┬──────┘
                                                                    │
                                  success ┌──────────┐   failure    │
                                ◀─────────│  ready   │              ▼
                                          └──────────┘        ┌──────────┐
                                                              │  failed  │──┐ retry
                                                              └──────────┘◀─┘ (≤3)
```

Mirror this in the `SeparationJob` domain object — see
[06-data-model.md](06-data-model.md#separationjob).

## 6. Progress reporting

Demucs processes in chunks, so we can emit progress (`processed_chunks / total_chunks`)
to Redis as the job runs. The API exposes it via:
- **SSE / WebSocket** (preferred): push `queued → processing(42%) → ready`.
- **Polling** fallback: `GET /jobs/{id}` returns the same status.

See [07-api-layer.md](07-api-layer.md#progress-streaming) and
[08-ui-design.md](08-ui-design.md#processing-state).

## 7. Worker skeleton

```python
# stemme/worker/tasks.py
from stemme.ml.separator import StemSeparator
from stemme.storage import get_storage          # interface, vendor chosen by config
from stemme.repositories import song_repo, stem_repo, job_repo
from stemme.cache import cache

separator = StemSeparator("htdemucs_6s")          # loaded ONCE per process

def separate_song(song_id: str, job_id: str) -> None:
    job_repo.set_status(job_id, "processing")
    storage = get_storage()
    try:
        song = song_repo.get(song_id)
        src = storage.download_to_scratch(song.source_key)

        result = separator.separate(src, segment=10.0)     # chunked

        stems = []
        for name, tensor in result.stems.items():
            key = f"stems/{song_id}/{name}.flac"
            storage.put_audio(key, tensor, result.sample_rate, fmt="flac")
            stems.append(stem_repo.build(song_id, name, key, tensor, result.sample_rate))

        stem_repo.save_all(stems)
        song_repo.mark_ready(song_id)
        cache.warm_manifest(song)                          # SET manifest + dedup keys
        job_repo.set_status(job_id, "ready")
    except Exception as exc:                               # retried by the queue
        job_repo.fail(job_id, error=str(exc))
        raise
```

Note how the worker depends only on **interfaces** (`get_storage`, repositories,
`StemSeparator`) — it knows nothing about HTTP, auth, Supabase, or R2.
