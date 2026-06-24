"""Object-storage selection. The rest of the app depends on the ObjectStorage
interface (base.py), never on a concrete vendor — so swapping Supabase Storage
for Cloudflare R2 later is a config flip, not a refactor (docs/04 §4-§5)."""
from functools import lru_cache

from stemme.config import get_settings
from stemme.storage.base import ObjectStorage
from stemme.storage.local_storage import LocalStorage
from stemme.storage.s3_storage import S3Storage


@lru_cache
def get_storage() -> ObjectStorage:
    settings = get_settings()
    if settings.storage_is_local:
        # Dev (or no S3 creds): serve audio from disk via /media.
        return LocalStorage(settings)
    # Prod: both Supabase Storage and R2 speak S3, so one adapter serves both;
    # only the endpoint/credentials differ (carried in Settings).
    return S3Storage(settings)
