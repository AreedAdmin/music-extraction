# Backend Phases — a build-along architecture guide

These docs teach **how the StemMe backend is built and architected, one phase at a
time**. Each `phase-x.md` is written to be read like a lesson: it explains the
*concept*, *why* we do it that way, *how* it's implemented in this repo (with file
pointers), and *how to run/verify* it — so you can follow the reasoning, not just the
result.

- The **master plan** (scope, sequencing, decisions) lives in
  [`../docs/10-backend-implementation-plan.md`](../docs/10-backend-implementation-plan.md).
- The **deep design** for each layer (model, pipeline, storage, cache, data model,
  API) lives in [`../docs/02`–`07`](../docs).
- These phase docs are the **narrated build** that ties those together as working code
  under [`../backend`](../backend).

## How to read each phase doc

Every `phase-x.md` follows the same shape:

1. **Goal** — what this phase delivers, in one line.
2. **Concepts** — the architecture ideas the phase teaches (the learning core).
3. **What we built** — concept → file map.
4. **How to run & verify** — exact commands + expected output.
5. **Definition of done / deferred** — what's intentionally left for later.
6. **What's next** — and, where relevant, the frontend cutover point.

## Phases

| Phase | Doc | Concept in one line | Status |
|------:|-----|---------------------|--------|
| 0 | [phase-0.md](phase-0.md) | **Spike first** — validate the riskiest assumption (the model) before any infra | ✅ done |
| 1 | [phase-1.md](phase-1.md) | **Contract-first skeleton** — a runnable API that already speaks the frontend's contract, with clean layered seams | ✅ done |
| 2 | [phase-2.md](phase-2.md) | **Read path** — DB + cache-aside + signed URLs; first frontend cutover (browse + play ready songs) | ✅ done |
| 3 | [phase-3.md](phase-3.md) | **Ingestion** — upload, content-hash dedup, instant preview | ✅ done |
| 4 | [phase-4.md](phase-4.md) | **Async separation** — queue (thread/RQ) + Demucs worker, idempotent jobs | ✅ done |
| 5 | [phase-5.md](phase-5.md) | **Live progress (SSE)** — real-time bar; mock fully retired | ✅ done |
| 6 | _phase-6.md_ | Auth & security (JWT, RLS, rate limits) | ⏳ planned |
| 7 | _phase-7.md_ | Hardening, observability, deploy | ⏳ planned |

> Each planned doc is authored when its phase is built, so the narration always matches
> the code that actually shipped.

## The mental model that runs through every phase

```
Frontend (the contract)  ──calls──▶  API layer (FastAPI, camelCase JSON)
                                         │ depends on PORTS (interfaces), not vendors
                       ┌─────────────────┼──────────────────┐
                       ▼                 ▼                  ▼
                 repositories         cache              storage
                 (Postgres)          (Redis)         (Supabase→R2)
                       └─────────────────┬──────────────────┘
                                         ▼
                              domain objects (framework-free)
                                         ▲
                                         │
                              worker + ml (Demucs)  ── the slow path
```

Two ideas recur: **the frontend's `ApiClient` is the contract we implement** (we never
redesign it), and **everything external sits behind an interface** so vendors and the ML
model stay swappable.
