"""Application configuration (12-factor: everything from the environment).

`Settings` is the single typed source of config. It is cached so the whole app
shares one instance. Every field is optional with a sane default so the app boots
in any environment — unconfigured external services just show as "not_configured"
in /health rather than crashing the process at import time.
"""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_prefix="STEMME_",
        extra="ignore",
    )

    app_env: str = "development"
    api_title: str = "StemMe API"
    api_version: str = "0.1.0"
    # Absolute base URL this API is reachable at — used to build local media URLs.
    api_base_url: str = "http://localhost:8000"

    # Postgres (Supabase). Falls back to a local SQLite file for dev (see
    # `effective_database_url`) so the app runs with zero setup.
    database_url: str | None = None
    # Postgres schema the app's tables live in (set via search_path on connect).
    # Ignored for SQLite dev.
    db_schema: str = "stemme"

    # Where LocalStorage keeps audio in dev (served at /media). Ignored for S3/R2.
    media_dir: str = "./media"

    # Cache TTLs (seconds).
    cache_manifest_ttl: int = 3600

    # Ingestion + separation.
    max_upload_bytes: int = 50 * 1024 * 1024  # 50 MB
    separation_model: str = "htdemucs_6s"

    # Redis (cache + queue broker) — wired in Phase 2/4.
    redis_url: str | None = None

    # Object storage (S3-compatible). Same interface for Supabase Storage and R2.
    storage_backend: str = "supabase"  # "supabase" | "r2"
    storage_endpoint_url: str | None = None
    storage_bucket: str = "stemme-audio"
    storage_access_key_id: str | None = None
    storage_secret_access_key: str | None = None
    storage_region: str = "ap-south-1"
    signed_url_ttl: int = 3600  # seconds

    # API.
    cors_origins: list[str] = ["http://localhost:3000"]

    @property
    def effective_database_url(self) -> str:
        """Configured Postgres URL, or a local SQLite file for dev."""
        return self.database_url or "sqlite:///./stemme_dev.db"

    @property
    def storage_is_local(self) -> bool:
        """Use the LocalStorage adapter when explicitly requested, or whenever
        S3 credentials are absent — so dev needs no object store."""
        if self.storage_backend == "local":
            return True
        return not (self.storage_access_key_id and self.storage_secret_access_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
