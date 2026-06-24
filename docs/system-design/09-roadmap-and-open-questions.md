# 09 — Roadmap & Open Questions

This document sequences the build, names the decisions still open, and flags the
non-engineering blockers (notably **legal/copyright**) that gate a public launch.

---

## 1. Phased delivery

### Phase 0 — Spike (prove the core)
- Run `htdemucs_6s` locally on a handful of songs; listen to all six stems.
- Confirm separation time on your target hardware (GPU vs CPU).
- Confirm the **piano/guitar quality** is acceptable for the product promise.
- Deliverable: a Gradio demo (upload → 6 stems) — pure Python, throwaway.

> This phase de-risks the single biggest assumption (the model is good enough) before
> any infrastructure is built.

### Phase 1 — MVP (vertical slice, single user)
- FastAPI API: `POST /songs`, `/jobs/{id}/events`, `/songs/{id}/stems`, `search`.
- RQ + Redis queue; one GPU worker with the model loaded once.
- Supabase Postgres schema + Supabase Storage (S3) for blobs.
- Redis cache: dedup index + manifest + signed-URL cache.
- UI: FastAPI+HTMX (or keep Gradio) with the basic stem player.
- Deliverable: upload → separate → cached → play, end to end.

### Phase 2 — Productionize
- Supabase Auth (JWT) + Postgres RLS.
- CDN in front of storage; signed-URL TTL tuning.
- Worker autoscaling on queue depth (scale to zero when idle).
- Observability: cache-hit rate, dedup rate, job duration, queue depth, error rate.
- Retries, orphan-job sweeper, rate limiting on upload/separate.
- Production UI (Next.js) with full multitrack player.

### Phase 3 — Scale & optimize
- **Cloudflare R2 migration** (dual-write → backfill → cutover; see [04 §5](04-storage-layer.md#5-supabase-storage--cloudflare-r2-migration-plan)).
- Acoustic fingerprinting (Chromaprint) for cross-encoding dedup.
- Model quality upgrade (RoFormer/ensemble) if guitar/piano feedback demands it.
- Cost tuning: storage tiering, lossless-on-demand, GPU right-sizing.

```
Phase 0 ──▶ Phase 1 ──▶ Phase 2 ──▶ Phase 3
 spike      MVP slice    harden       scale
 (model)    (e2e)        (auth/obs)   (R2/quality)
```

## 2. The R2 migration trigger

Stay on Supabase Storage until **one** of these is true, then execute the migration in
[04 §5](04-storage-layer.md#5-supabase-storage--cloudflare-r2-migration-plan):
- Monthly **egress cost** on Supabase becomes material vs R2's zero-egress.
- You need **finer CDN/cache control** than Supabase Storage offers.
- Storage volume / pricing tiers make R2 meaningfully cheaper at your scale.

Because the storage interface ([04 §4](04-storage-layer.md#4-the-storage-abstraction-key-to-the-r2-migration))
hides the backend and keys are identical across vendors, this is a config flip after a
backfill — not a rewrite.

## 3. Legal & copyright ⚠️ (launch blocker, not engineering blocker)

This is the most important non-technical risk. Stem separation creates **derivative
works** of (often copyrighted) recordings and stores/serves them.

Decisions to make **before public launch**:
1. **Ingestion policy.** User-uploaded content only (user asserts rights)? A licensed
   catalog? Both? This shapes the "search the library" feature heavily.
2. **Model checkpoint license.** Confirm the terms of the exact `htdemucs_6s` weights
   you ship and whether they permit commercial use ([02 §8](02-model-layer.md#8-model-licensing--verify-before-commercial-launch-)).
3. **Storage/serving rights.** Whether you may store and serve stems derived from
   third-party recordings — get a legal read.
4. **Takedown / DMCA process** and terms of service for uploads.

None of these change the architecture, but they gate go-live. Track them as explicit
launch gates.

## 4. Open decisions (for review)

| # | Decision | Options | Default / lean |
|---|----------|---------|----------------|
| D1 | Output formats | flac only / mp3 only / both (stream + lossless) | **Both** (stream mp3/opus + lossless flac) |
| D2 | UI tech | Gradio / FastAPI+HTMX / Next.js | **HTMX for MVP, Next.js for prod** |
| D3 | Queue | RQ / Celery / managed (SQS) | **RQ → Celery/managed** |
| D4 | GPU hosting | Always-on / scale-to-zero serverless GPU | **Scale-to-zero on queue depth** |
| D5 | Dedup | Content hash only / + acoustic fingerprint | **Hash first, acoustic later** |
| D6 | Lossless storage | Always / on-demand | **On-demand** to cut storage cost |
| D7 | Premium tier | 4-stem `htdemucs_ft` higher quality? | Defer — revisit post-launch |
| D8 | Real-time vs batch UX | Always async with progress | **Async** (confirmed by model latency) |

> These are the things most worth your input on the next iteration. D2, D4, and the
> Phase-3 model-quality call are the highest-leverage.

## 5. Cost model (qualitative)

| Cost driver | Grows with | Mitigation |
|-------------|-----------|------------|
| GPU inference | **Unique** new tracks | Dedup + cache (run-once) |
| Object storage | Total stems stored | Lossless-on-demand, lifecycle/tiering |
| **Egress** | Stem plays/downloads | CDN + **R2 zero-egress** (Phase 3) |
| Postgres/Redis | Metadata + cache size | Small values only; never store audio |

The architecture's central cost lever is **separate-once**: dedup + cache means GPU and
storage scale with *unique* content, not with traffic.

## 6. Observability (Phase 2)

Minimum dashboards/alerts:
- Queue depth & job wait time (autoscaling signal).
- Job duration & failure rate by error category.
- **Cache hit rate** (manifest) and **dedup hit rate** (cost saved).
- CDN cache-hit ratio; storage egress.
- API latency (fast path should be sub-second p95).

## 7. Security checklist

- Private buckets; access only via short-lived signed URLs.
- JWT verification on every API call; Postgres RLS for row ownership.
- Rate limit upload/separate (they cost GPU) and search.
- Validate/cap uploads (type, size, duration) before storing or processing.
- Secrets (storage keys, service role) server-side only, via env/secret manager.
- Sanitize filenames; never trust client-provided storage keys.

## 8. Summary of key recommendations

1. **Model:** pretrained **Hybrid Transformer Demucs `htdemucs_6s`** — CNN + Transformer,
   the only off-the-shelf true 6-stem model. Don't train your own for v1.
2. **Shape:** decoupled, queue-backed; fast synchronous plane (API + cache) vs slow
   async plane (queue + GPU worker).
3. **Run-once economics:** fingerprint dedup + cache so each track is separated once.
4. **Cache = manifest + signed URLs in Redis; bytes via object storage + CDN** (don't
   put audio in Redis).
5. **Storage behind an interface;** start on Supabase Storage, migrate to R2 by config
   flip once egress justifies it.
6. **Resolve the legal/licensing gates before public launch** — they don't block
   building, they block shipping.
