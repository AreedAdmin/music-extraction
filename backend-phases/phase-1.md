# Phase 1 — Contract-First API Skeleton

> **Goal:** a runnable FastAPI app that **already speaks the frontend's API contract**
> and has every architectural seam in place (config, domain, storage/cache/DB ports,
> routers) — but with external services not yet wired. It boots anywhere and `/health`
> is green.

Code: [`../backend/stemme`](../backend/stemme) · Plan: [`../docs/10`](../docs/10-backend-implementation-plan.md) §Phase 1 · API design: [`../docs/07`](../docs/07-api-layer.md)

---

## 1. Concept: contract-first (the frontend already defined the API)

We built the frontend first, against a mock. That mock wasn't throwaway — it pinned down
the **exact contract** the backend must honor:

- `frontend/lib/api/client.ts` — the methods (`search`, `getSong`, `uploadSong`, …).
- `frontend/lib/types.ts` — the shapes (`Song`, `Stem`, `JobState`, …).

So the backend's job is **not** to design an API; it's to *implement an existing one*.
This is "contract-first" development: agree the interface, then build to it. The payoff
is that the frontend can flip from mock → real one endpoint at a time with zero UI
changes (it already has the `NEXT_PUBLIC_API_MODE` switch and a stubbed `RealApiClient`).

### The one mismatch we resolve: casing

The frontend speaks **camelCase** (`songId`, `durationSec`); Python likes snake_case. We
don't compromise either side — we let Pydantic translate:

```python
class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)
```

We write `song_id` in Python; the wire gets `songId`. FastAPI serializes by alias by
default, so responses come out camelCase for free. See
[`stemme/api/schemas.py`](../backend/stemme/api/schemas.py). We verified it: the live
OpenAPI shows `songId`, `durationSec`, `originalUrl`.

## 2. Concept: the application factory

[`stemme/main.py`](../backend/stemme/main.py) builds the app inside `create_app()` rather
than at import time:

```python
def create_app() -> FastAPI:
    app = FastAPI(...)
    app.add_middleware(CORSMiddleware, ...)
    app.include_router(health.router); app.include_router(songs.router); ...
    return app

app = create_app()   # ASGI entrypoint: `uvicorn stemme.main:app`
```

Why a factory? All wiring lives in one obvious place, and tests (or a future worker) can
construct an app with different config instead of being stuck with whatever the import
side-effect produced. `app` is just the instance uvicorn serves.

## 3. Concept: 12-factor config that boots anywhere

[`stemme/config.py`](../backend/stemme/config.py) uses `pydantic-settings`: one typed
`Settings` object, populated from environment variables (prefix `STEMME_`), cached so the
whole app shares one instance.

The important design choice: **every field is optional with a default.** An unconfigured
database doesn't crash the process at import — it just surfaces as `not_configured` in
`/health`. That keeps the skeleton runnable before any external service exists, which is
exactly what a Phase 1 deliverable needs.

### Liveness vs readiness

[`/health`](../backend/stemme/api/routers/health.py) is a **liveness** check: "is the
process up?" — always 200. It *also* reports which dependencies are configured/reachable,
which is handy while we wire them in. Knowing the difference matters: orchestrators
restart on failed liveness but only withhold traffic on failed readiness.

## 4. Concept: layered / hexagonal architecture (ports & adapters)

This is the backbone idea. The **domain** sits at the center and knows nothing about the
web, the database, or any vendor. Everything external is reached through an **interface
(port)**; concrete implementations are **adapters**.

```
            API schemas  ─┐                        ┌─ S3Storage  (adapter)
 frontend ─▶ (transport)  ├▶  domain objects  ◀────┤  RedisCache (adapter)
            repositories ─┘   (framework-free)      └─ SQLAlchemy repo (adapter, Phase 2)
                 ▲ ports (Protocol interfaces)
```

In the code:
- **Domain** — [`stemme/domain/models.py`](../backend/stemme/domain/models.py): plain
  dataclasses `Song`/`Stem`/`SeparationJob` + enums. No FastAPI, no ORM, no Pydantic.
- **Ports** — Python `Protocol`s:
  [`storage/base.py`](../backend/stemme/storage/base.py),
  [`cache/cache.py`](../backend/stemme/cache/cache.py),
  [`repositories/base.py`](../backend/stemme/repositories/base.py).
- **Adapters** — [`storage/s3_storage.py`](../backend/stemme/storage/s3_storage.py)
  (boto3, lazy client). The rest of the app calls `get_storage()` and gets *an
  `ObjectStorage`*, never "Supabase" or "R2" by name.

**Why this matters concretely:** the documented Supabase → Cloudflare R2 migration
(docs/04 §5) becomes a config flip, because nothing imports a vendor directly. And tests
can pass in-memory fakes that satisfy the same `Protocol`. Dependency inversion buys you
both swappability and testability.

> The adapters use **lazy** clients (created on first use, not at import). That's what
> lets the app boot with no credentials — you only hit "not configured" if you actually
> call the adapter.

## 5. Concept: three representations of the same thing

A `Song` shows up in three forms, and we keep them separate on purpose:

| Form | Lives in | Job |
|------|----------|-----|
| **API schema** (`SongOut`) | `api/schemas.py` | the JSON wire shape (camelCase) |
| **Domain object** (`Song`) | `domain/models.py` | business logic, framework-free |
| **DB row** | `migrations/0001_init.sql` (Phase 2 maps it) | durable storage |

Conflating them is the classic trap: your database schema leaks into your JSON, or your
HTTP framework leaks into your business rules. Three thin layers means each can change
without dragging the others.

## 6. Concept: OpenAPI-first stubs (declare the whole surface now)

[`api/routers/songs.py`](../backend/stemme/api/routers/songs.py) and
[`jobs.py`](../backend/stemme/api/routers/jobs.py) declare **every** endpoint now — full
paths, params, and response models — but each returns `501 Not Implemented` tagged with
the phase that will build it. Benefits: the OpenAPI docs already describe the complete
contract, and each later phase is just "fill in this stub."

**Gotcha worth learning — route order:** literal paths must be declared *before* path
params. `/songs/search` and `/songs/recent` come before `/songs/{song_id}`, otherwise
FastAPI would match `search` as a `song_id`. Routers match in declaration order.

## 7. Concept: migrations as the schema source of truth

[`migrations/0001_init.sql`](../backend/migrations/0001_init.sql) is the DDL for
`songs`/`stems`/`separation_jobs` (docs/04 §2). Committing schema as versioned SQL means
the database is reproducible and reviewable, not hand-edited in a console. We use
`create table if not exists` so re-applying is safe.

## 8. What we built — concept → file

| Concept | File |
|---|---|
| App factory + CORS | `stemme/main.py` |
| Typed env config | `stemme/config.py` |
| camelCase schemas | `stemme/api/schemas.py` |
| Liveness/health | `stemme/api/routers/health.py` |
| Endpoint stubs (full contract) | `stemme/api/routers/{songs,jobs}.py` |
| Framework-free domain | `stemme/domain/{models,enums}.py` |
| Storage port + S3 adapter | `stemme/storage/{base,s3_storage}.py` |
| Cache port (Redis, lazy) | `stemme/cache/cache.py` |
| Repository ports | `stemme/repositories/base.py` |
| Schema DDL | `migrations/0001_init.sql` |
| Packaging / container | `pyproject.toml`, `Dockerfile` |
| Smoke tests | `tests/test_health.py` |

## 9. Run & verify

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
pytest                                  # green
uvicorn stemme.main:app --reload        # http://localhost:8000

curl localhost:8000/health              # {"status":"ok","components":{...}}
curl -i localhost:8000/songs            # (POST) 501 — "… Phase 3 (ingestion)."
open localhost:8000/docs                # interactive OpenAPI: full contract, camelCase
```

> Gotcha we hit: the upload route declares a file form, which needs `python-multipart`
> (now a dependency). FastAPI fails at startup without it — a useful reminder that
> multipart support is a separate package.

## 10. Definition of done / deferred

**Done:** app boots with no external services; `/health` green; full contract visible in
OpenAPI; camelCase verified; tests pass; Dockerfile builds the image.

**Deferred (by design):** real DB/Redis/storage connections, any business logic, auth —
wired exactly where the stubs say.

## 11. What's next

[Phase 2](phase-2.md) — the read path: implement `search`/`recent`/`getSong`/`getStems`
against Postgres with Redis cache-aside and signed-URL minting, seed a few ready demo
songs, and do the first frontend cutover (browse + play a ready song).
