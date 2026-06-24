# Phase 3 — Ingestion (upload + dedup)

> **Goal:** accept a real uploaded file at `POST /songs` — fingerprint it,
> deduplicate, store the source audio, and register a `queued` song — then cut
> over the frontend's upload flow. Separation is still triggered separately
> (that's Phase 4); this phase just gets the track *into* the system.

Code: [`../backend/stemme/services/ingestion.py`](../backend/stemme/services/ingestion.py) · Plan: [`../docs/10`](../docs/10-backend-implementation-plan.md) §Phase 3 · Pipeline: [`../docs/03`](../docs/03-inference-pipeline.md)

---

## 1. Concept: the fingerprint is what makes "separate once" possible

The product promise is *separate a track once, serve it forever*. The mechanism is
a **content fingerprint**: a SHA-256 of the uploaded bytes
([`ingestion.fingerprint`](../backend/stemme/services/ingestion.py)). Two uploads of
the same file produce the same hash, so we can recognise "we already have this" and
skip re-ingesting (and, later, re-separating). The `fingerprint` column is `unique`,
so the database itself enforces one row per distinct track.

```
upload bytes ──sha256──▶ fingerprint ──┬─ seen before?  → return existing (deduped)
                                        └─ new?          → store + create 'queued' song
```

This is the cheapest possible optimization: the work you never do. A popular track
uploaded by 100 users is ingested once.

## 2. Concept: ingestion ≠ separation (explicit user intent)

Notice what `upload_song` does **not** do: it doesn't start separating. It stores the
source and creates a `queued` song, full stop. Separation is a separate, explicit
step ("Split This" → Phase 4). Two reasons:
- **Cost/intent.** Separation is the expensive GPU operation; we only spend it when
  the user asks. Uploading to preview shouldn't burn compute.
- **It matches the UX** the frontend already has (preview the original, then decide).

So a song's life starts at `queued` meaning *"ingested, awaiting a split request"* —
not *"a job is running."*

## 3. Concept: store the source, serve a preview immediately

The uploaded audio goes to object storage under `sources/{song_id}{ext}` via the same
`ObjectStorage` port from Phase 2. Because `getSong` already builds `originalUrl` from
`source_key`, an uploaded track is **immediately previewable** (the "listen before you
split" button) with zero extra code — the read path we built in Phase 2 just works on
the new row.

## 4. Concept: validate at the edge

The router ([`songs.py`](../backend/stemme/api/routers/songs.py)) rejects empty files,
oversized files (`max_upload_bytes`, 50 MB), and non-audio types **before** any work.
Validation belongs at the boundary so the service layer only ever sees acceptable
input. (For very large files you'd stream to storage instead of reading into memory;
we read fully here for simplicity and note it as a future improvement.)

## 5. What we built — concept → file

| Concept | File |
|---|---|
| Fingerprint, dedup, store, create row | `stemme/services/ingestion.py` |
| `POST /songs` (validate → ingest) | `stemme/api/routers/songs.py` |
| `create` / `find_by_fingerprint` | `stemme/repositories/sql.py` |
| Real `uploadSong` (multipart fetch) | `frontend/lib/api/real.ts` |
| Tests (upload, dedup, rejects) | `tests/test_ingestion.py` |

## 6. Run & verify

```bash
curl -F "file=@song.mp3" http://localhost:8000/songs      # 202 {songId, status:"queued", deduped:false}
curl -F "file=@song.mp3" http://localhost:8000/songs      # 202 {deduped:true}  (same bytes)
curl http://localhost:8000/songs/<songId>                 # status queued, originalUrl set, no stems
```
Verified: `pytest` covers upload → queued song with preview URL, identical-bytes
dedup, and rejection of empty/non-audio uploads.

**Frontend cutover:** `RealApiClient.uploadSong` now POSTs `multipart/form-data`. In
real mode the upload page registers the track on the backend and the song page
previews the real uploaded audio.

## 7. Definition of done / deferred

**Done:** real uploads with content-hash dedup; source stored; immediate preview;
frontend upload cut over.

**Deferred:** actually splitting the track (**Phase 4**); acoustic (near-duplicate)
fingerprinting and streamed uploads (docs/03 §2.3) — later.

## 8. What's next

[Phase 4](phase-4.md): the async separation pipeline — a job queue + a worker that
runs Demucs and writes the six stems, plus `POST /songs/{id}/separate` and
`GET /jobs/{id}`.
