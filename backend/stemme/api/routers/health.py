"""Health: liveness + a light readiness probe of each dependency.

The endpoint returns 200 whenever the process is up (liveness). The `components`
map is a readiness signal: it pings the DB and Redis (when configured) and reports
the storage mode, so you can see at a glance what's wired.
"""
from fastapi import APIRouter

from stemme import db
from stemme.api.schemas import HealthOut
from stemme.cache.cache import get_cache
from stemme.config import get_settings

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthOut)
def health() -> HealthOut:
    s = get_settings()

    redis_status = "not_configured"
    if s.redis_url:
        redis_status = "ok" if get_cache().ping() else "error"

    return HealthOut(
        status="ok",
        env=s.app_env,
        components={
            "database": "ok" if db.ping() else "error",
            "redis": redis_status,
            "storage": "local" if s.storage_is_local else "configured",
        },
    )
