"""Separation-job endpoints: status poll (Phase 4) + live SSE stream (Phase 5)."""
import asyncio
import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from stemme.api.schemas import JobStateOut
from stemme.db import get_db, get_sessionmaker
from stemme.services import separation as separation_service

router = APIRouter(prefix="/jobs", tags=["jobs"])

# How often the SSE stream polls the job's progress.
_SSE_POLL_SECONDS = 0.5


@router.get("/{job_id}", response_model=JobStateOut)
def get_job(job_id: str, db: Session = Depends(get_db)):
    res = separation_service.get_job(db, job_id)
    if res is None:
        raise HTTPException(status_code=404, detail="job not found")
    return res


@router.get("/{job_id}/events")
async def job_events(job_id: str):
    """Server-Sent Events stream of job status/progress until a terminal state.

    Each event is a JSON payload matching the frontend `JobState` (camelCase). We
    poll the job row (works with or without Redis); a Redis pub/sub fast-path is a
    later optimization. The connection closes once the job is ready/failed.
    """

    async def stream():
        last_key: str | None = None
        while True:
            db = get_sessionmaker()()
            try:
                res = separation_service.get_job(db, job_id)
            finally:
                db.close()

            if res is None:
                yield f"data: {json.dumps({'error': 'job not found'})}\n\n"
                return

            payload = {
                "jobId": res.job_id,
                "status": res.status.value,
                "progress": res.progress,
                "error": res.error,
            }
            key = f"{payload['status']}:{payload['progress']}"
            if key != last_key:
                last_key = key
                yield f"data: {json.dumps(payload)}\n\n"

            if payload["status"] in ("ready", "failed"):
                return
            await asyncio.sleep(_SSE_POLL_SECONDS)

    return StreamingResponse(stream(), media_type="text/event-stream")
