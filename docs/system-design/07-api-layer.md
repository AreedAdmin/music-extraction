# 07 — API Layer

The API is a **stateless FastAPI service**. It validates input, enforces auth,
orchestrates reads (cache → DB) and writes (enqueue jobs), mints signed URLs, and
streams progress. It never runs ML inference and never blocks on long work.

---

## 1. Why FastAPI

- **Async-native** — fits the I/O-bound nature of the API (DB, Redis, storage, queue).
- **Pydantic-typed** — request/response schemas double as validation + OpenAPI docs.
- **First-class SSE/WebSocket** for progress streaming.
- Pairs cleanly with `supabase-py` and an async Redis/queue client.

## 2. Endpoint map

| Method | Path | Purpose | Path |
|--------|------|---------|------|
| `POST` | `/songs` | Upload a file → fingerprint → dedup → maybe enqueue | slow or fast |
| `GET`  | `/songs/search?q=` | Search the library | fast |
| `GET`  | `/songs/{id}` | Song metadata + status | fast |
| `GET`  | `/songs/{id}/stems` | Stem manifest + signed URLs | **fast path** |
| `POST` | `/songs/{id}/separate` | (Re)trigger separation (e.g. model upgrade) | slow |
| `GET`  | `/jobs/{id}` | Poll job status/progress | fast |
| `GET`  | `/jobs/{id}/events` | **SSE** stream of status/progress | fast |
| `GET`  | `/songs/{id}/stems/{type}/download` | Lossless download (redirect to signed URL) | fast |

## 3. Auth & authorization

- **Supabase Auth** issues JWTs to the browser. The API verifies the JWT on every
  request (a dependency that decodes + validates against Supabase's JWKS).
- **Postgres RLS** (see [04](04-storage-layer.md)) enforces row ownership at the DB
  level; the API passes the user identity through.
- **Workers** use the service role (bypass RLS) since they act system-wide.

```python
# stemme/api/deps.py
from fastapi import Depends, HTTPException, Header

async def current_user(authorization: str = Header(...)) -> "User":
    token = authorization.removeprefix("Bearer ").strip()
    user = verify_supabase_jwt(token)          # validates signature + expiry
    if not user:
        raise HTTPException(401, "invalid token")
    return user
```

## 4. The two key endpoints

### 4.1 Fast path — get stems

```python
@router.get("/songs/{song_id}/stems", response_model=SongOut)
async def get_stems(song_id: str, user=Depends(current_user)):
    manifest = cache.get_manifest(song_id)                 # Redis first
    if manifest is None:                                   # cache miss → rebuild
        song = song_repo.get(song_id)
        if not song or not song.is_ready:
            raise HTTPException(404, "stems not ready")
        cache.warm_manifest(song)
        manifest = song.to_manifest()
    # attach fresh (cached) signed URLs just before responding
    for stem in manifest["stems"]:
        stem["url"] = cache.get_or_set_url(stem["storage_key"], storage.signed_url)
    return manifest
```

### 4.2 Slow path — upload & enqueue

```python
@router.post("/songs", response_model=UploadAccepted, status_code=202)
async def upload_song(file: UploadFile, user=Depends(current_user)):
    raw = await file.read()                                # for large files, stream instead
    fp = Song.compute_fingerprint(raw)

    existing_id = cache.get_song_id_for_fingerprint(fp) \
        or (s.id if (s := song_repo.find_by_fingerprint(fp)) else None)
    if existing_id:
        return UploadAccepted(song_id=existing_id, job_id="-", status="ready")  # dedup hit

    key = f"uploads/{uuid4()}{Path(file.filename).suffix}"
    storage.put_file_bytes(key, raw, file.content_type)
    song = Song.from_upload(audio_bytes=raw, source_key=key, owner_id=user.id,
                            title=file.filename)
    song_repo.create(song)
    job = job_repo.create(song_id=song.id)
    queue.enqueue("separate_song", song.id, job.id)
    return UploadAccepted(song_id=song.id, job_id=job.id, status="queued")
```

Note both the **dedup short-circuit** (run-once) and the immediate `202` return (never
block on inference).

## 5. Search

```python
@router.get("/songs/search", response_model=list[SearchResult])
async def search(q: str, limit: int = 20, offset: int = 0, user=Depends(current_user)):
    cached = cache.get_search(q, limit, offset)
    if cached is not None:
        return cached
    results = song_repo.search(q, limit, offset)      # Postgres full-text (see schema)
    out = [SearchResult(song_id=s.id, title=s.title, artist=s.artist,
                        has_stems=s.is_ready) for s in results]
    cache.set_search(q, limit, offset, out)
    return out
```

Uses the GIN full-text index from [04](04-storage-layer.md). Results carry `has_stems`
so the UI knows whether selecting the song is a fast hit or will trigger separation.

## 6. Progress streaming

Stem separation is long, so the UI needs live status. Provide **SSE** (simplest) with a
polling fallback:

```python
@router.get("/jobs/{job_id}/events")
async def job_events(job_id: str, user=Depends(current_user)):
    async def stream():
        last = None
        while True:
            state = cache.get_job(job_id)              # {status, progress}
            if state != last:
                yield f"data: {json.dumps(state)}\n\n"
                last = state
            if state and state["status"] in ("ready", "failed"):
                break
            await asyncio.sleep(1)
    return StreamingResponse(stream(), media_type="text/event-stream")
```

The worker writes `cache.set_job(...)` as it processes chunks (see
[03 §6](03-inference-pipeline.md#6-progress-reporting)).

## 7. Cross-cutting API concerns

| Concern | Approach |
|---------|----------|
| Rate limiting | Per-user limits in Redis (esp. on upload/separate — they cost GPU) |
| File limits | Max size + duration cap; validate content type before storing |
| Idempotency | Upload dedup by fingerprint; safe to retry uploads |
| Pagination | `limit`/`offset` (or cursor) on search |
| Errors | Consistent JSON error envelope; map domain errors → HTTP codes |
| CORS | Restrict to the StemMe web origin(s) |
| Validation | Pydantic schemas reject malformed payloads at the edge |

## 8. Request flow recap

```
POST /songs ─────────▶ dedup? ─yes─▶ 202 {status: ready}      (fast)
                          │no
                          ▼
                  store source + enqueue ─▶ 202 {job_id}      (slow begins)
GET /jobs/{id}/events ──▶ SSE: processing 0→100% ─▶ ready
GET /songs/{id}/stems ─▶ manifest + signed URLs ─▶ player     (fast)
```
