# Phase 4 — Async Separation Pipeline (the heart)

> **Goal:** turn "Split This" into real 6-stem separation. A job queue hands the
> work to a worker that runs Demucs `htdemucs_6s`, writes the stems, and updates
> progress — without ever blocking an HTTP request.

Code: [`../backend/stemme/worker`](../backend/stemme/worker), [`../backend/stemme/ml`](../backend/stemme/ml) · Plan: [`../docs/10`](../docs/10-backend-implementation-plan.md) §Phase 4 · Pipeline: [`../docs/03`](../docs/03-inference-pipeline.md) · Model: [`../docs/02`](../docs/02-model-layer.md)

---

## 1. Concept: never block the request on slow work

Separation takes seconds-to-minutes. If `POST /separate` ran it inline, the HTTP
request would hang and time out. So we **decouple**: the endpoint creates a job,
hands it to a queue, and returns `202 Accepted {jobId}` immediately. A **worker**
does the heavy lifting out-of-band; the client watches progress via `GET /jobs/{id}`
(and the SSE stream in Phase 5). This is the fast-plane / slow-plane split from
[docs/01](../docs/01-architecture.md).

```
POST /separate ─▶ create job (queued) ─▶ enqueue ─▶ 202 {jobId}     (returns instantly)
                                            │
                                            ▼ (worker, out of band)
              download source → Demucs → upload 6 stems → mark ready → progress→1.0
```

## 2. Concept: one task, two delivery mechanisms (dev vs prod)

The tension: a real queue needs Redis + a separate worker process, but we want dev to
stay zero-setup. The resolution is an abstraction —
[`worker/queue.py`](../backend/stemme/worker/queue.py)'s `enqueue_separation` — with
two backends chosen by config:

- **No Redis (dev):** run the task in a **daemon thread** inside the API process.
- **Redis set (prod):** enqueue to **RQ**; a separate `rq worker` consumes it.

Crucially, **both call the exact same `run_separation(song_id, job_id)`**
([`worker/tasks.py`](../backend/stemme/worker/tasks.py)). The task is pure and
ID-driven — it reads everything it needs from the DB/storage — so it doesn't care who
invoked it. That's what lets the same code be a thread in dev and a distributed worker
in prod.

> Why ID-driven? The job payload is just two strings. The queue stays tiny, jobs are
> replayable, and nothing about HTTP/auth leaks into the worker.

## 3. Concept: load the model once

[`ml/get_separator()`](../backend/stemme/ml/__init__.py) builds **one** `StemSeparator`
per process and caches it (`lru_cache`). Loading `htdemucs_6s` is expensive; doing it
per job would dominate runtime. The first job pays the load cost (~3 s); every job
after reuses the resident model. `StemSeparator`
([`ml/separator.py`](../backend/stemme/ml/separator.py)) is the Phase 0 spike promoted
to a reusable service — torch/demucs are imported lazily so the API process only loads
them when a separation actually runs.

## 4. Concept: idempotent trigger + the job state machine

[`services/separation.py`](../backend/stemme/services/separation.py)'s `separate` is
**idempotent** (docs/03 §2.4):

- song already `ready` → return a ready/dedup result (no job)
- a job already `queued`/`processing` → return *that* job (no new one)
- otherwise → create a `queued` job and enqueue

So double-clicks, retries, and at-least-once queue delivery can't spawn duplicate
separations. The job moves `queued → processing → ready | failed`, mirrored in the
`separation_jobs` row.

## 5. Concept: progress + cache invalidation

The worker writes progress to the job row at milestones (downloaded 0.1 → inference
done 0.7 → per-stem upload up to 1.0), which is what `GET /jobs/{id}` and the SSE
stream report. On completion it does one easy-to-forget but critical thing:
**`cache.invalidate_manifest(song_id)`**. The song's manifest was cached in Phase 2
while it was stem-less; after separation that cache entry is stale, so we drop it and
let the next read rebuild the now-six-stem manifest. (Forgetting this is a classic
"why are my new stems not showing?" bug.)

## 6. What we built — concept → file

| Concept | File |
|---|---|
| Demucs wrapper (load once, separate) | `stemme/ml/separator.py`, `ml/__init__.py` |
| The job (download→infer→upload→ready) | `stemme/worker/tasks.py` |
| Queue: thread (dev) / RQ (prod) | `stemme/worker/queue.py` |
| Idempotent trigger + job read | `stemme/services/separation.py` |
| Job rows (CRUD, progress, active) | `stemme/repositories/sql.py` (`SQLJobRepository`) |
| `POST /songs/{id}/separate`, `GET /jobs/{id}` | `stemme/api/routers/{songs,jobs}.py` |
| Real `separate` + `getJob` | `frontend/lib/api/real.ts` |
| Tests (idempotency, fake-separator run) | `tests/test_separation.py` |

## 7. Run & verify

Dev (no Redis — thread queue, model in-process):
```bash
curl -X POST http://localhost:8000/songs/<id>/separate     # {jobId, status:"queued"}
curl http://localhost:8000/jobs/<jobId>                      # processing 0.1 → ready 1.0
curl http://localhost:8000/songs/<id>                        # status ready, 6 stems
```
Verified **live with the real model**: separating a seeded track ran
`queued → processing → ready` in ~7 s and produced all six stems. `pytest` covers the
plumbing with a fake separator (fast, no torch) — idempotent `separate`, and
`run_separation` yielding 6 stems + a `ready` job.

Prod (decoupled): set `STEMME_REDIS_URL`, install the worker extra, and run a worker:
```bash
pip install -e ".[worker]"
rq worker stemme            # consumes jobs; scale these independently of the API
```

## 8. Definition of done / deferred

**Done:** real Demucs separation off the request path; idempotent trigger; job
status/progress; stems stored + song marked ready; stale manifest invalidated;
frontend cut over.

**Deferred:** retries/backoff + orphan-job sweep (**Phase 7**), GPU workers + autoscale
(deploy), chunked progress *during* inference, output encoding to mp3/opus.

## 9. What's next

[Phase 5](phase-5.md): replace polling with a live **SSE** stream so the UI's progress
bar updates in real time, and retire the mock fallback entirely.
