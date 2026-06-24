# Phase 5 — Live Progress (Server-Sent Events)

> **Goal:** push live job progress to the browser so the processing screen animates
> in real time, instead of the UI repeatedly asking "are we there yet?". With this,
> the real backend covers the *entire* contract and the mock can be fully retired.

Code: [`../backend/stemme/api/routers/jobs.py`](../backend/stemme/api/routers/jobs.py) · Plan: [`../docs/10`](../docs/10-backend-implementation-plan.md) §Phase 5 · API: [`../docs/07`](../docs/07-api-layer.md)

---

## 1. Concept: SSE — the right tool for one-way progress

Three ways to get progress to a browser:

| | Polling | **SSE** | WebSocket |
|---|---|---|---|
| Direction | client pulls | **server → client push** | full duplex |
| Protocol | many HTTP reqs | one long-lived HTTP response | separate ws upgrade |
| Browser API | `setInterval` + fetch | **`EventSource`** | `WebSocket` |
| Fit for "job progress" | wasteful | **ideal** | overkill |

Progress is **one-way** (server tells client) and **streaming**, so SSE is the natural
fit: a single `GET` that holds the connection open and emits `data:` frames. It's
plain HTTP (no upgrade), auto-reconnects, and the browser side is a few lines.

## 2. Concept: the SSE wire format

[`GET /jobs/{id}/events`](../backend/stemme/api/routers/jobs.py) returns a
`StreamingResponse` with media type `text/event-stream`. Each event is literally:

```
data: {"jobId":"…","status":"processing","progress":0.7,"error":null}\n\n
```

A JSON payload (the frontend's `JobState`, camelCase) per frame, blank line as the
delimiter. We emit only on change, and **close the stream when the job reaches
`ready`/`failed`** so the client knows it's done.

## 3. Concept: poll-the-source vs pub/sub (and why polling is fine here)

Our async generator polls the job row every 0.5 s and yields when the state changes.
A "purer" design would have the worker publish to Redis pub/sub and the SSE endpoint
subscribe — zero polling. We deliberately poll the DB because:
- it works **with or without Redis** (consistent with the whole dev story), and
- a 2 Hz read of one indexed row is negligible.

The Redis pub/sub fast-path is a clean future optimization that doesn't change the
client contract — the browser still just listens to the same SSE endpoint.

> Trade-off to know: each SSE connection holds a worker/async task for the job's
> duration. Fine at small scale; at large scale you'd cap concurrent streams or move
> to pub/sub. We note it rather than pretend it's free.

## 4. Concept: the frontend cutover (and closing the loop)

[`RealApiClient.subscribeJob`](../frontend/lib/api/real.ts) opens an `EventSource`,
parses each frame, and calls the same `onUpdate` callback the mock used — so
`useJobProgress` and the processing screen work unchanged. One subtlety we handle:
the server **closes** the stream on a terminal state, and `EventSource`
auto-reconnects by default; so on a `ready`/`failed` frame (and on error) we call
`es.close()` to stop it replaying. The returned unsubscribe also closes it on unmount.

With upload (Phase 3), separate + getJob (Phase 4), and now SSE all real,
`RealApiClient` no longer delegates anything to the mock — **the full app runs on the
real backend** in `real` mode. The mock remains only as the offline, no-backend
experience (the committed default).

## 5. What we built — concept → file

| Concept | File |
|---|---|
| SSE endpoint (stream until terminal) | `stemme/api/routers/jobs.py` |
| `EventSource` subscription + cleanup | `frontend/lib/api/real.ts` |
| Fully-real client (mock fallback gone) | `frontend/lib/api/real.ts` |
| SSE test (terminal event streamed) | `tests/test_separation.py` |

## 6. Run & verify

```bash
curl -N http://localhost:8000/jobs/<jobId>/events
# data: {"jobId":"…","status":"processing","progress":0.1,...}
# data: {"jobId":"…","status":"processing","progress":0.85,...}
# data: {"jobId":"…","status":"ready","progress":1.0,...}
```
Verified **live**: streaming a running separation emitted progressive `processing`
frames then a terminal `ready`. `pytest` asserts the endpoint returns
`text/event-stream` and streams the terminal event.

End-to-end in `real` mode: upload a song → "Split This" → the processing bar animates
from the SSE stream → the player loads — all against the backend.

## 7. Definition of done / deferred

**Done:** real-time progress via SSE; frontend subscribed; mock fully retired in real
mode; the entire `ApiClient` contract is backed by the real API.

**Deferred:** Redis pub/sub fast-path; per-connection limits; heartbeat/keepalive
comments for proxies. These are scale concerns, not correctness.

## 8. What's next

The functional product is complete end-to-end on the real backend. Remaining phases
are about **production-readiness**, and they need decisions/credentials:
- **Phase 6 — Auth & security:** Supabase Auth (JWT verification), Postgres RLS,
  per-user ownership, rate limits. Needs a Supabase project + frontend login.
- **Phase 7 — Hardening & deploy:** retries, orphan sweep, metrics, and a deploy
  target (GPU worker pool, managed Redis/Postgres, CDN).
