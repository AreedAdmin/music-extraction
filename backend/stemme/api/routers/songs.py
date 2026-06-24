"""Song + ingestion endpoints.

Read endpoints (search/recent/get/stems) are implemented in Phase 2. Ingestion
(POST /songs) and separation (POST /songs/{id}/separate) remain stubs until
Phases 3 and 4.

Route-order note: literal paths `/search` and `/recent` are declared BEFORE the
`/{song_id}` path param, otherwise FastAPI would match "search" as a song id.
"""
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from stemme.api.schemas import SearchResultOut, SongOut, UploadAccepted
from stemme.config import get_settings
from stemme.db import get_db
from stemme.services import ingestion as ingestion_service
from stemme.services import separation as separation_service
from stemme.services import songs as songs_service

router = APIRouter(prefix="/songs", tags=["songs"])

_AUDIO_EXTS = (".mp3", ".wav", ".flac", ".m4a", ".ogg")


@router.get("/search", response_model=list[SearchResultOut])
def search(
    q: str = Query("", description="search query"),
    limit: int = 20,
    offset: int = 0,
    db: Session = Depends(get_db),
):
    return songs_service.search_songs(db, q, limit, offset)


@router.get("/recent", response_model=list[SearchResultOut])
def recent(limit: int = 12, db: Session = Depends(get_db)):
    return songs_service.recent_songs(db, limit)


@router.get("/{song_id}", response_model=SongOut)
def get_song(song_id: str, db: Session = Depends(get_db)):
    out = songs_service.get_song_out(db, song_id)
    if out is None:
        raise HTTPException(status_code=404, detail="song not found")
    return out


@router.get("/{song_id}/stems", response_model=SongOut)
def get_stems(song_id: str, db: Session = Depends(get_db)):
    # Same manifest shape as get_song; in prod this is the cached manifest path.
    out = songs_service.get_song_out(db, song_id)
    if out is None:
        raise HTTPException(status_code=404, detail="song not found")
    return out


@router.post("", response_model=UploadAccepted, status_code=202)
async def upload_song(file: UploadFile = File(...), db: Session = Depends(get_db)):
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="empty file")
    if len(data) > get_settings().max_upload_bytes:
        raise HTTPException(status_code=413, detail="file too large (max 50 MB)")
    name = file.filename or "upload"
    is_audio = (file.content_type or "").startswith("audio/") or name.lower().endswith(_AUDIO_EXTS)
    if not is_audio:
        raise HTTPException(status_code=400, detail="unsupported file type (use mp3/wav/flac/m4a/ogg)")
    return ingestion_service.upload_song(
        db, data=data, filename=name, content_type=file.content_type
    )


@router.post("/{song_id}/separate", response_model=UploadAccepted, status_code=202)
def separate(song_id: str, db: Session = Depends(get_db)):
    res = separation_service.separate(db, song_id)
    if res is None:
        raise HTTPException(status_code=404, detail="song not found")
    return res
