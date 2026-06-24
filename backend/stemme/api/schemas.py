"""API request/response schemas.

CRITICAL: these emit **camelCase** JSON to match the frontend contract exactly
(`frontend/lib/types.ts`). We write Pythonic snake_case fields and let the
`to_camel` alias generator produce camelCase on the wire; `populate_by_name=True`
means we can also build these from snake_case in code. FastAPI serializes by
alias by default, so responses come out camelCase with no extra work.
"""
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from stemme.domain.enums import SongStatus, StemType


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class StemOut(CamelModel):
    type: StemType
    url: str | None = None
    download_url: str | None = None  # -> downloadUrl
    format: str


class SongOut(CamelModel):
    song_id: str  # -> songId
    status: SongStatus
    title: str | None = None
    artist: str | None = None
    duration_sec: float | None = None  # -> durationSec
    original_url: str | None = None  # -> originalUrl
    stems: list[StemOut] = []


class SearchResultOut(CamelModel):
    song_id: str
    title: str | None = None
    artist: str | None = None
    has_stems: bool  # -> hasStems
    original_url: str | None = None


class UploadAccepted(CamelModel):
    song_id: str
    job_id: str  # -> jobId
    status: SongStatus
    deduped: bool = False


class JobStateOut(CamelModel):
    job_id: str
    status: SongStatus
    progress: float  # 0..1
    error: str | None = None


class HealthOut(BaseModel):
    status: str
    env: str
    components: dict[str, str]
