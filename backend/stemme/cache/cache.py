"""Redis cache — the fast-memory layer (docs/05).

Cache-aside: read here first, fall back to Postgres on a miss, then populate. The
cache stores MANIFESTS (a song's metadata + storage keys) and the dedup index —
never audio bytes, never signed URLs (those expire and are minted per request).

Graceful degradation: if Redis isn't configured or is unreachable, every method
quietly no-ops (reads return None, writes do nothing). The read path then always
falls through to the database — correct, just uncached — so dev needs no Redis.
"""
import json
from functools import lru_cache

from stemme.config import get_settings


class Cache:
    def __init__(self, redis_url: str | None):
        self._redis_url = redis_url
        self._client = None  # lazy

    def _client_or_none(self):
        if not self._redis_url:
            return None
        if self._client is None:
            try:
                import redis  # lazy import

                self._client = redis.from_url(self._redis_url, decode_responses=True)
            except Exception:
                return None
        return self._client

    def ping(self) -> bool:
        c = self._client_or_none()
        if not c:
            return False
        try:
            return bool(c.ping())
        except Exception:
            return False

    # --- manifest cache-aside ---
    def get_manifest(self, song_id: str) -> dict | None:
        c = self._client_or_none()
        if not c:
            return None
        try:
            raw = c.get(f"manifest:{song_id}")
            return json.loads(raw) if raw else None
        except Exception:
            return None

    def set_manifest(self, song_id: str, manifest: dict, ttl: int) -> None:
        c = self._client_or_none()
        if not c:
            return
        try:
            c.set(f"manifest:{song_id}", json.dumps(manifest), ex=ttl)
        except Exception:
            pass

    def invalidate_manifest(self, song_id: str) -> None:
        c = self._client_or_none()
        if not c:
            return
        try:
            c.delete(f"manifest:{song_id}")
        except Exception:
            pass

    # --- dedup index (used from Phase 3) ---
    def get_song_id_for_fingerprint(self, fingerprint: str) -> str | None:
        c = self._client_or_none()
        if not c:
            return None
        try:
            return c.get(f"dedup:{fingerprint}")
        except Exception:
            return None

    def set_dedup(self, fingerprint: str, song_id: str) -> None:
        c = self._client_or_none()
        if not c:
            return
        try:
            c.set(f"dedup:{fingerprint}", song_id)
        except Exception:
            pass


@lru_cache
def get_cache() -> Cache:
    return Cache(get_settings().redis_url)
