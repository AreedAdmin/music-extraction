"""Read-path service: turns stored songs into API responses.

This is where the layers meet for reads:
  repository (Postgres)  +  cache (Redis, cache-aside)  +  storage (signed URLs)

Key separation: we cache the MANIFEST (metadata + storage keys), but mint the
(possibly short-lived, signed) URLs fresh on every request. That keeps expiring
URLs out of the cache while still saving the DB round-trip (docs/05).
"""
from sqlalchemy.orm import Session

from stemme.api.schemas import SearchResultOut, SongOut, StemOut
from stemme.cache.cache import get_cache
from stemme.config import get_settings
from stemme.domain.enums import SongStatus
from stemme.domain.models import Song
from stemme.repositories.sql import SQLSongRepository
from stemme.storage import get_storage


def _song_to_manifest(song: Song) -> dict:
    """Cacheable representation: everything except expiring URLs."""
    return {
        "song_id": song.song_id,
        "status": song.status.value,
        "title": song.title,
        "artist": song.artist,
        "duration_sec": song.duration_sec,
        "source_key": song.source_key,
        "stems": [
            {"type": s.stem_type.value, "storage_key": s.storage_key, "format": s.format}
            for s in song.stems
        ],
    }


def _manifest_to_song_out(manifest: dict) -> SongOut:
    storage = get_storage()
    source_key = manifest.get("source_key")
    return SongOut(
        song_id=manifest["song_id"],
        status=SongStatus(manifest["status"]),
        title=manifest.get("title"),
        artist=manifest.get("artist"),
        duration_sec=manifest.get("duration_sec"),
        original_url=storage.signed_url(source_key) if source_key else None,
        stems=[
            StemOut(
                type=s["type"],
                url=storage.signed_url(s["storage_key"]),
                download_url=storage.signed_url(s["storage_key"]),
                format=s["format"],
            )
            for s in manifest.get("stems", [])
        ],
    )


def _to_search_result(song: Song) -> SearchResultOut:
    storage = get_storage()
    return SearchResultOut(
        song_id=song.song_id,
        title=song.title,
        artist=song.artist,
        has_stems=song.status == SongStatus.READY and len(song.stems) == 6,
        original_url=storage.signed_url(song.source_key) if song.source_key else None,
    )


def get_song_out(db: Session, song_id: str) -> SongOut | None:
    """Cache-aside read for a single song."""
    cache = get_cache()
    manifest = cache.get_manifest(song_id)
    if manifest is None:
        song = SQLSongRepository(db).get(song_id)
        if song is None:
            return None
        manifest = _song_to_manifest(song)
        cache.set_manifest(song_id, manifest, get_settings().cache_manifest_ttl)
    return _manifest_to_song_out(manifest)


def search_songs(db: Session, query: str, limit: int, offset: int) -> list[SearchResultOut]:
    songs = SQLSongRepository(db).search(query, limit, offset)
    return [_to_search_result(s) for s in songs]


def recent_songs(db: Session, limit: int) -> list[SearchResultOut]:
    songs = SQLSongRepository(db).recent(limit)
    return [_to_search_result(s) for s in songs]
