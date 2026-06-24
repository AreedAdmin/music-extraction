"""Database engine + session wiring.

Lazy by design: the engine is created on first use (not at import), so the app and
tests can set config first. The same code targets Postgres (Supabase, prod) or a
local SQLite file (dev) purely via `effective_database_url`. We keep the ORM column
types portable so both backends work from one set of models.
"""
from collections.abc import Iterator

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from stemme.config import get_settings

_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


class Base(DeclarativeBase):
    pass


def is_sqlite() -> bool:
    return get_settings().effective_database_url.startswith("sqlite")


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        settings = get_settings()
        url = settings.effective_database_url
        if url.startswith("sqlite"):
            connect_args = {"check_same_thread": False}
        else:
            # Resolve unqualified table names to our schema (then public) so the
            # ORM models — which stay schema-agnostic to also work on SQLite —
            # read/write the `stemme` schema on Postgres.
            connect_args = {"options": f"-c search_path={settings.db_schema},public"}
        _engine = create_engine(url, connect_args=connect_args, future=True)
    return _engine


def get_sessionmaker() -> sessionmaker[Session]:
    global _SessionLocal
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)
    return _SessionLocal


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request."""
    db = get_sessionmaker()()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create tables from the ORM. Used for the local SQLite dev DB and tests;
    in prod the Postgres schema is owned by migrations/0001_init.sql."""
    from stemme.repositories import tables  # noqa: F401 — register models on Base

    Base.metadata.create_all(get_engine())


def ping() -> bool:
    try:
        with get_engine().connect() as conn:
            conn.execute(text("select 1"))
        return True
    except Exception:
        return False
