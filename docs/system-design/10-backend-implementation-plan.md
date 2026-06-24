# 10 — Backend Implementation Plan

How we build the StemMe Python backend, in reviewable phases. The backend's job is
to become a **drop-in `RealApiClient`** behind the contract the frontend already
calls — not to invent a new API.

> Status: **Phase 0 in progress.** Phases are sequenced so each one makes one or more
> frontend `ApiClient` methods real and the app keeps working throughout.

---

## 1. Guiding principles

1. **Contract-first.** The authoritative API contract is already written, in code:
   - `frontend/lib/api/client.ts` — the `ApiClient` interface (methods).
   - `frontend/lib/types.ts` — the wire types (shapes).
   We implement that contract; we do not redesign it.
2. **Incremental cutover.** The frontend already switches `mock ↔ real` via
   `NEXT_PUBLIC_API_MODE` and ships a stubbed `RealApiClient`. Each phase implements a
   few methods and flips the frontend for those, leaving the rest on the mock. The app
   never goes dark.
3. **Build on the design docs.** `docs/02–07` specify model, pipeline, storage, cache,
   data model and API. This plan sequences them into buildable slices.
4. **Run-once economics.** Fingerprint dedup + cache so each unique track is separated
   at most once (docs/01, docs/05).

## 2. Stack (confirms docs/00–07)

| Concern | Choice |
|---|---|
| API | FastAPI + Uvicorn, Pydantic v2 |
| DB access | SQLModel/SQLAlchemy + repositories; Supabase Postgres |
| Cache / broker | Redis |
| Queue / worker | RQ (MVP) → Celery or managed queue later |
| ML | PyTorch + torchaudio + Demucs `htdemucs_6s` |
| Object storage | S3 client (`boto3`) → Supabase Storage now, Cloudflare R2 later |
| Packaging | `uv` or Poetry; Docker; one image, two entrypoints (api / worker) |

## 3. Contract reconciliation (decide before Phase 1)

The frontend types are **camelCase** (`songId`, `durationSec`, `originalUrl`,
`hasStems`, `jobId`); docs/07 wrote snake_case illustratively. The frontend is now the
authority, so the backend **emits camelCase JSON** (Pydantic `alias_generator=to_camel`
+ `populate_by_name=True`). Three frontend needs to honor explicitly: `getRecent`
(recent/popular), `originalUrl` (signed URL to the **source** track for preview), and
SSE at `/jobs/{id}/events`.

### Endpoint ↔ frontend method ↔ phase

| `ApiClient` method | Endpoint | Phase |
|---|---|---|
| `search`, `getRecent` | `GET /songs/search`, `GET /songs/recent` | 2 |
| `getSong`, `getStems` | `GET /songs/{id}`, `GET /songs/{id}/stems` | 2 |
| `uploadSong` | `POST /songs` (multipart) | 3 |
| `separate` | `POST /songs/{id}/separate` | 4 |
| `getJob` | `GET /jobs/{id}` | 4 |
| `subscribeJob` | `GET /jobs/{id}/events` (SSE) | 5 |

## 4. Phases

### Phase 0 — Model spike (de-risk the core) ← current
A throwaway script that loads `htdemucs_6s`, separates one track into 6 stems, and
reports latency on our hardware. Confirms the product promise before any infra is built.
- Input for the run: `frontend/public/samples/mix.wav` (the synthetic 12 s mix already
  in the repo) — lets us validate the full load → infer → 6 outputs path offline.
- **Deliverable:** `backend/scripts/spike_separate.py` + recorded timing/quality notes
  (appended to §7 below).
- **Verify:** six stem files written; CPU runtime per minute-of-audio recorded.

### Phase 1 — Scaffold & infra wiring
FastAPI skeleton, `pydantic-settings` config, Dockerfile, `/health`. Supabase tables
(`songs`, `stems`, `separation_jobs`) via migration (docs/04). Storage abstraction
(S3 client) + Redis client + repositories + camelCase Pydantic schemas.
- **Deliverable:** app boots; connects to Postgres/Redis/Storage; `/health` green.
- **Verify:** health endpoint + a DB/round-trip smoke test. *No frontend cutover.*

### Phase 2 — Read path (browse + play a ready song)
Implement `search`/`recent`/`getSong`/`getStems` with signed-URL minting + Redis
manifest cache (cache-aside, docs/05). Seed DB + storage with a few pre-separated demo
songs (mirroring the current frontend fixtures).
- **Cutover:** implement those four methods in `RealApiClient`; flip to real →
  **Home/search and the stem player for ready songs run against the backend.**

### Phase 3 — Ingestion (upload + dedup + preview)
`POST /songs`: stream upload → storage staging → fingerprint (content hash) → dedup
check → create `song` row (`queued`) → return `UploadAccepted{deduped}`. Serve
`originalUrl` for the source track.
- **Cutover:** `RealApiClient.uploadSong` → **upload flow + "Split This" preview of the
  original work**; separation still deferred.

### Phase 4 — Async separation pipeline (the heart)
RQ worker + `StemSeparator` (Demucs from Phase 0, loaded once per process, docs/02–03).
`POST /songs/{id}/separate` enqueues (idempotent); worker runs download → preprocess →
chunked inference → encode → upload stems → DB write → warm cache → mark ready.
`GET /jobs/{id}` returns status/progress.
- **Cutover:** `separate` + `getJob` → **"Split This" triggers real 6-stem separation;
  ProcessingView polls progress.** CPU works; GPU optional.

### Phase 5 — Live progress (SSE)
`GET /jobs/{id}/events` streams worker progress via Redis pub/sub.
- **Cutover:** `subscribeJob` via `EventSource` → live progress bar. **Mock fully
  retired — `NEXT_PUBLIC_API_MODE=real` everywhere.**

### Phase 6 — Auth & security
Supabase Auth JWT verification dependency, Postgres RLS, per-user ownership, rate limits
on upload/separate, CORS lockdown, upload caps/validation (docs/07). Frontend attaches
the Supabase session JWT.

### Phase 7 — Hardening & deploy
Retries/backoff, orphan-job sweeper, structured logs, metrics (queue depth, job
duration, cache-hit, dedup rate), error envelopes. Deploy: API containers + worker pool
(scale-to-zero on queue depth) + managed Redis/Postgres + CDN (docs/01, docs/09).

### Future (docs/09, out of MVP)
Cloudflare R2 migration, acoustic fingerprinting, RoFormer/ensemble quality upgrade.

## 5. Proposed module structure
```
backend/
  scripts/spike_separate.py     # Phase 0 (throwaway)
  stemme/
    api/        FastAPI app, routers, schemas (camelCase), deps (auth)
    domain/     Song/Stem/SeparationJob, enums           (docs/06)
    repositories/  Postgres access -> domain objects
    storage/    ObjectStorage interface + Supabase/R2 impls (docs/04)
    cache/      Redis cache-aside (manifest, dedup, urls, status) (docs/05)
    ml/         StemSeparator wrapping Demucs             (docs/02)
    worker/     RQ tasks: separate_song                   (docs/03)
    config.py, main.py (api entry), worker.py (worker entry)
  migrations/   Supabase SQL
  tests/
```

## 6. Decisions (defaults assumed unless you say otherwise)

| # | Decision | Default we're proceeding with |
|---|---|---|
| D1 | Wire format | **camelCase JSON** (zero frontend change) |
| D2 | Dev inference hardware | **CPU** for the spike/dev; GPU worker pool wired in Phase 7 (ECS-friendly) |
| D3 | Auth timing | **Deferred to Phase 6** (keep early phases fast) |
| D4 | Deploy target | **TBD** — decided before Phase 7; doesn't affect 0–6 |

## 7. Phase 0 findings (spike run — 2026-06-24)

**Environment:** macOS (Darwin 24.x), Python 3.10.11, **CPU**.
Installed: `torch 2.12.1`, `torchaudio 2.11.0`, `demucs 4.0.1`, `soundfile 0.14`.

**Model:** `htdemucs_6s` — checkpoint **52.4 MB**, downloads + loads in **~3 s**.
`model.sources = ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano']` ✅ six stems,
exactly the set the product needs (we map to the frontend display order by name).

**Input:** the repo's synthetic 12 s mix (`frontend/public/samples/mix.wav`), 44.1 kHz.

**Result:** ✅ six stems written, each 12.0 s / 44.1 kHz / stereo, all with non-zero RMS
(real signal, not silence). The full `load → preprocess → apply_model → write` path works.

**Latency (CPU):** inference **4.3 s for 12 s** of audio → **RTF ≈ 0.36×** →
**~21 s per minute** of audio on this machine. (i.e. faster than real-time even on CPU.)
Extrapolated: a 3.5-min song ≈ **~75 s** on CPU.

**Takeaways for the build:**
- ✅ Model choice confirmed: `htdemucs_6s` is the right pretrained 6-stem model and runs
  out of the box. Checkpoint is small; load time is negligible if the model stays
  resident in the worker (docs/02 §6).
- ✅ **CPU is viable for dev/MVP** (~75 s/song). Production should still use a GPU pool
  for throughput (docs/02 §7); the spike sets the CPU baseline to compare against.
- ✅ The `apply_model` + `soundfile` I/O pattern works cleanly — carry it into
  `stemme/ml/StemSeparator` for Phase 4.
- ⚠️ **Quality not yet judged.** The synthetic-tone input validates the *pipeline*, not
  separation *quality*. Re-run on a real licensed song before committing — pay attention
  to guitar/piano, the known-weak stems (docs/02 §5).

Reproduce: `cd backend && python scripts/spike_separate.py --device cpu`.
