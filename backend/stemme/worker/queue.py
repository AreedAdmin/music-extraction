"""Job dispatch. Same task, two delivery mechanisms chosen by config:

  - Redis configured  -> enqueue to RQ; a separate `rq worker` process runs it.
  - No Redis (dev)     -> run in a daemon thread inside the API process.

This keeps dev zero-setup (no broker, no worker) while prod gets a real decoupled
queue just by setting STEMME_REDIS_URL and running a worker (docs/03 §3).
"""
import threading

from stemme.config import get_settings


def enqueue_separation(song_id: str, job_id: str) -> None:
    if get_settings().redis_url:
        _enqueue_rq(song_id, job_id)
    else:
        _enqueue_thread(song_id, job_id)


def _enqueue_thread(song_id: str, job_id: str) -> None:
    from stemme.worker.tasks import run_separation

    threading.Thread(
        target=run_separation, args=(song_id, job_id), daemon=True, name=f"sep-{job_id[:8]}"
    ).start()


def _enqueue_rq(song_id: str, job_id: str) -> None:
    import redis
    from rq import Queue

    conn = redis.from_url(get_settings().redis_url)
    Queue("stemme", connection=conn).enqueue(
        "stemme.worker.tasks.run_separation", song_id, job_id, job_timeout=1800
    )
