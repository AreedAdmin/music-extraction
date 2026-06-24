"""Test config: isolate every run in a fresh temp SQLite DB + temp media dir,
using the LocalStorage backend. These env vars are set BEFORE any stemme module
is imported, so `get_settings()` (cached) picks them up.
"""
import os
import tempfile

_tmp = tempfile.mkdtemp(prefix="stemme-test-")
os.environ["STEMME_DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["STEMME_MEDIA_DIR"] = f"{_tmp}/media"
os.environ["STEMME_STORAGE_BACKEND"] = "local"
os.environ["STEMME_API_BASE_URL"] = "http://testserver"
# Ensure no stray REDIS_URL leaks in from the real environment.
os.environ.pop("STEMME_REDIS_URL", None)
