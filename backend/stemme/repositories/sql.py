"""SQLAlchemy-backed repository — the adapter that satisfies the SongRepository
port (repositories/base.py). It returns DOMAIN objects (Song/Stem), never ORM
rows, so services and routers stay independent of the database library.
"""
import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from stemme.domain.enums import SongSource, SongStatus, StemType
from stemme.domain.models import SeparationJob, Song, Stem
from stemme.repositories.tables import JobRow, SongRow, StemRow


def _to_job(row: JobRow) -> SeparationJob:
    return SeparationJob(
        job_id=row.id,
        song_id=row.song_id,
        model_name=row.model_name,
        status=SongStatus(row.status),
        progress=row.progress,
        attempts=row.attempts,
        error=row.error,
    )


def _to_stem(row: StemRow) -> Stem:
    return Stem(
        stem_type=StemType(row.stem_type),
        storage_key=row.storage_key,
        format=row.format,
        size_bytes=row.size_bytes,
        sample_rate=row.sample_rate,
    )


def _to_song(row: SongRow) -> Song:
    return Song(
        song_id=row.id,
        fingerprint=row.fingerprint,
        source_key=row.source_key,
        source=SongSource(row.source),
        status=SongStatus(row.status),
        title=row.title,
        artist=row.artist,
        duration_sec=row.duration_sec,
        sample_rate=row.sample_rate,
        owner_id=row.owner_id,
        stems=[_to_stem(s) for s in row.stems],
    )


class SQLSongRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, song_id: str) -> Song | None:
        row = self.db.execute(
            select(SongRow).options(selectinload(SongRow.stems)).where(SongRow.id == song_id)
        ).scalar_one_or_none()
        return _to_song(row) if row else None

    def find_by_fingerprint(self, fingerprint: str) -> Song | None:
        row = self.db.execute(
            select(SongRow)
            .options(selectinload(SongRow.stems))
            .where(SongRow.fingerprint == fingerprint)
        ).scalar_one_or_none()
        return _to_song(row) if row else None

    def search(self, query: str, limit: int, offset: int) -> list[Song]:
        stmt = select(SongRow).options(selectinload(SongRow.stems))
        q = query.strip().lower()
        if q:
            like = f"%{q}%"
            stmt = stmt.where(
                or_(
                    func.lower(SongRow.title).like(like),
                    func.lower(SongRow.artist).like(like),
                )
            )
        stmt = stmt.order_by(SongRow.created_at).offset(offset).limit(limit)
        return [_to_song(r) for r in self.db.execute(stmt).scalars().all()]

    def recent(self, limit: int) -> list[Song]:
        stmt = (
            select(SongRow)
            .options(selectinload(SongRow.stems))
            .order_by(SongRow.created_at.desc())
            .limit(limit)
        )
        return [_to_song(r) for r in self.db.execute(stmt).scalars().all()]

    # --- write paths (used from Phase 3+) ---
    def create(self, song: Song) -> Song:
        self.db.add(
            SongRow(
                id=song.song_id,
                title=song.title,
                artist=song.artist,
                duration_sec=song.duration_sec,
                sample_rate=song.sample_rate,
                fingerprint=song.fingerprint,
                source_key=song.source_key,
                source=song.source.value,
                status=song.status.value,
                owner_id=song.owner_id,
            )
        )
        self.db.commit()
        return song

    def mark_ready(self, song_id: str) -> None:
        row = self.db.get(SongRow, song_id)
        if row:
            row.status = SongStatus.READY.value
            self.db.commit()

    def add_stem(
        self, song_id: str, stem_type: StemType, storage_key: str, fmt: str, sample_rate: int
    ) -> None:
        self.db.add(
            StemRow(
                id=uuid.uuid4().hex,
                song_id=song_id,
                stem_type=stem_type.value,
                storage_key=storage_key,
                format=fmt,
                sample_rate=sample_rate,
            )
        )
        self.db.commit()


class SQLJobRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, job_id: str) -> SeparationJob | None:
        row = self.db.get(JobRow, job_id)
        return _to_job(row) if row else None

    def create(self, job: SeparationJob) -> SeparationJob:
        self.db.add(
            JobRow(
                id=job.job_id,
                song_id=job.song_id,
                model_name=job.model_name,
                status=job.status.value,
                progress=job.progress,
                attempts=job.attempts,
            )
        )
        self.db.commit()
        return job

    def active_for_song(self, song_id: str) -> SeparationJob | None:
        row = self.db.execute(
            select(JobRow)
            .where(JobRow.song_id == song_id)
            .where(JobRow.status.in_([SongStatus.QUEUED.value, SongStatus.PROCESSING.value]))
            .order_by(JobRow.created_at.desc())
        ).scalars().first()
        return _to_job(row) if row else None

    def set_progress(self, job_id: str, status: str, progress: float) -> None:
        row = self.db.get(JobRow, job_id)
        if row:
            row.status = status
            row.progress = progress
            self.db.commit()

    def fail(self, job_id: str, error: str) -> None:
        row = self.db.get(JobRow, job_id)
        if row:
            row.status = SongStatus.FAILED.value
            row.error = error
            self.db.commit()
