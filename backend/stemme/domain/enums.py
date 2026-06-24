"""Core vocabulary, shared by domain objects and API schemas (docs/06)."""
from enum import Enum


class StemType(str, Enum):
    VOCALS = "vocals"
    DRUMS = "drums"
    BASS = "bass"
    GUITAR = "guitar"
    PIANO = "piano"
    OTHER = "other"

    @classmethod
    def six_stem_set(cls) -> tuple["StemType", ...]:
        return (cls.VOCALS, cls.DRUMS, cls.BASS, cls.GUITAR, cls.PIANO, cls.OTHER)


class SongStatus(str, Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    READY = "ready"
    FAILED = "failed"


class SongSource(str, Enum):
    UPLOAD = "upload"
    LIBRARY = "library"
