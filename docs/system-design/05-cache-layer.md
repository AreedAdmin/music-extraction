# 05 — Cache Layer (Fast Memory)

This is the "fast memory layer" from the brief. It exists to make the **fast path**
fast: when a song's stems already exist, the user should get them in well under a
second without touching Postgres heavily, the queue, or the GPU.

The cache is **Redis** at the application tier plus a **CDN** at the edge for the audio
bytes themselves. Crucially, the cache is **derived state** — it can be wiped and
rebuilt from Postgres + object storage at any time.

---

## 1. The cache-aside pattern

```
read:  look in Redis ──HIT──▶ return
                  └──MISS──▶ read Postgres/Storage ──▶ populate Redis ──▶ return
write: worker finishes separation ──▶ write Postgres ──▶ warm Redis (manifest + dedup)
```

We use **cache-aside** (lazy population + explicit warming after separation), not
write-through, because the source of truth is Postgres and we want the cache to be
disposable.

## 2. What we cache (and what we don't)

| Cache this | Key | Value | TTL | Why |
|-----------|-----|-------|-----|-----|
| **Dedup index** | `dedup:{fingerprint}` | `song_id` | long / none | The run-once gate — avoids re-separating |
| **Stem manifest** | `manifest:{song_id}` | JSON: stems, keys, formats, durations | long | One lookup answers "is it ready + where are the stems" |
| **Signed URLs** | `url:{storage_key}` | signed URL string | < URL expiry | Avoid re-minting URLs every request |
| **Job status/progress** | `job:{job_id}` | status + progress | short | Powers polling/SSE without hitting PG |
| **Search results** | `search:{query_hash}` | page of song ids | short (minutes) | Hot queries served from memory |

| ❌ Do NOT cache | Why |
|-----------------|-----|
| **Raw stem audio bytes in Redis** | A single stem is megabytes; six stems × many songs would blow up RAM. Audio bytes belong in object storage + CDN, not Redis. |
| Anything that must never be lost | Redis is volatile; truth lives in Postgres/object storage. |

> **Key clarification of the brief:** "store the stems into cache" is best implemented
> as caching the **manifest and signed URLs** (the *map* to the stems), while the audio
> bytes are served fast from **object storage behind a CDN**. The CDN *is* the byte-level
> fast layer; Redis is the metadata fast layer. Together they make the fast path quick
> without keeping gigabytes of audio in memory.

## 3. Two-tier "fast memory" model

```
        request for a song's stems
                  │
                  ▼
        ┌───────────────────────┐   HIT   ┌──────────────────────────┐
        │  Redis (manifest +    │────────▶│ return manifest + signed │
        │  signed URLs)         │         │ CDN URLs (sub-second)     │
        └──────────┬────────────┘         └──────────────────────────┘
              MISS │
                   ▼
        ┌───────────────────────┐
        │ Postgres (truth) +    │  populate Redis, then return
        │ Storage (mint URL)    │
        └───────────────────────┘

        audio bytes themselves:  Browser ──▶ CDN edge cache ──▶ Object storage
```

So there are two complementary fast layers:
- **Redis** = fast answers to "does it exist and where" (the manifest/URLs).
- **CDN** = fast delivery of the audio bytes (edge-cached, close to the user).

## 4. Cache client sketch

```python
# stemme/cache/cache.py
import json
from stemme.config import settings
import redis

class Cache:
    def __init__(self):
        self.r = redis.from_url(settings.REDIS_URL)

    # --- dedup gate ---
    def get_song_id_for_fingerprint(self, fp: str) -> str | None:
        return self._get(f"dedup:{fp}")

    def set_dedup(self, fp: str, song_id: str) -> None:
        self.r.set(f"dedup:{fp}", song_id)            # no TTL: stable mapping

    # --- manifest (the fast-path answer) ---
    def get_manifest(self, song_id: str) -> dict | None:
        raw = self.r.get(f"manifest:{song_id}")
        return json.loads(raw) if raw else None

    def warm_manifest(self, song) -> None:
        self.r.set(f"manifest:{song.id}", json.dumps(song.to_manifest()), ex=settings.MANIFEST_TTL)
        self.set_dedup(song.fingerprint, str(song.id))

    # --- signed urls ---
    def get_or_set_url(self, key: str, mint) -> str:
        cached = self._get(f"url:{key}")
        if cached:
            return cached
        url = mint(key)                                # ObjectStorage.signed_url(...)
        self.r.set(f"url:{key}", url, ex=settings.SIGNED_URL_TTL - 60)  # expire before URL does
        return url

    # --- job status ---
    def set_job(self, job_id: str, status: str, progress: float) -> None:
        self.r.set(f"job:{job_id}", json.dumps({"status": status, "progress": progress}), ex=3600)

    def _get(self, k: str) -> str | None:
        v = self.r.get(k)
        return v.decode() if v else None
```

## 5. TTLs & invalidation

| Key | TTL strategy |
|-----|--------------|
| `dedup:{fingerprint}` | No TTL (stable). Invalidate only if a song is deleted/re-separated. |
| `manifest:{song_id}` | Long (e.g. hours–days), refreshed on read-miss. Invalidate on re-separation. |
| `url:{storage_key}` | **Shorter than the signed-URL expiry** (mint TTL minus a safety margin) so we never hand out an about-to-expire URL. |
| `job:{job_id}` | Short (e.g. 1 h) — only needed during/after a job. |
| `search:{query_hash}` | Minutes — search results can be slightly stale. |

**Invalidation events:** song deleted → drop `dedup`, `manifest`, `url:*` for its keys;
re-separation (model upgrade) → bump a model-version suffix in the manifest key
(`manifest:{song_id}:v2`) so old and new coexist cleanly.

## 6. Eviction & sizing

- Use Redis `maxmemory` with an LRU/LFU eviction policy (`allkeys-lru`). Because the
  cache is fully rebuildable from Postgres + storage, eviction is safe — a miss just
  triggers a repopulate.
- Keep values **small** (ids, JSON manifests, URL strings). Never store audio. This
  keeps the whole working set comfortably in memory and cheap.

## 7. Metrics to watch

- **Cache hit rate** for `manifest:*` — the headline "is the fast path fast" metric.
- **Dedup hit rate** — how often we avoid a separation (cost saved).
- **Signed-URL mint rate** — should be low if URL caching works.
- CDN cache-hit ratio for audio bytes.

Wire these into the observability plan in [09](09-roadmap-and-open-questions.md).
