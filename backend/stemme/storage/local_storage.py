"""Local-filesystem storage adapter for development.

Satisfies the same ObjectStorage port as S3Storage, but keeps audio under a local
directory served by FastAPI at /media. `signed_url` just returns an absolute
http URL — no signing needed locally. This is what lets the whole read path (and
audio playback) work in dev without any object store.
"""
import shutil
from pathlib import Path

from stemme.config import Settings


class LocalStorage:
    def __init__(self, settings: Settings):
        self._media_dir = Path(settings.media_dir)
        self._base_url = settings.api_base_url.rstrip("/")

    def _path(self, key: str) -> Path:
        return self._media_dir / key

    def put_bytes(self, key: str, data: bytes, content_type: str) -> None:
        p = self._path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def download_to_path(self, key: str, dest: Path) -> Path:
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(self._path(key), dest)
        return dest

    def signed_url(self, key: str, expires_in: int | None = None) -> str:
        # Served by the StaticFiles mount in stemme/main.py.
        return f"{self._base_url}/media/{key}"

    def exists(self, key: str) -> bool:
        return self._path(key).exists()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)
