"""SQLAlchemy ORM models — the DB row representation.

Mirrors migrations/0001_init.sql. Column types are kept portable (String/Text/
Float/Integer over Postgres-specific types) so the same models run on SQLite (dev)
and Postgres (prod). IDs are application-generated strings (uuid hex, or stable
slugs for seeds) rather than DB-side uuids, which keeps id generation in one place
and works identically on both engines.
"""
from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from stemme.db import Base


class SongRow(Base):
    __tablename__ = "songs"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    title: Mapped[str | None] = mapped_column(Text, nullable=True)
    artist: Mapped[str | None] = mapped_column(Text, nullable=True)
    duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    sample_rate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    channels: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fingerprint: Mapped[str] = mapped_column(Text, unique=True, index=True)
    source_key: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text, default="upload")
    status: Mapped[str] = mapped_column(Text, default="queued", index=True)
    owner_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    stems: Mapped[list["StemRow"]] = relationship(
        back_populates="song", cascade="all, delete-orphan"
    )


class StemRow(Base):
    __tablename__ = "stems"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"), index=True)
    stem_type: Mapped[str] = mapped_column(Text)
    storage_key: Mapped[str] = mapped_column(Text)
    format: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sample_rate: Mapped[int | None] = mapped_column(Integer, nullable=True)

    song: Mapped["SongRow"] = relationship(back_populates="stems")


class JobRow(Base):
    __tablename__ = "separation_jobs"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"), index=True)
    model_name: Mapped[str] = mapped_column(Text, default="htdemucs_6s")
    status: Mapped[str] = mapped_column(Text, default="queued", index=True)
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
