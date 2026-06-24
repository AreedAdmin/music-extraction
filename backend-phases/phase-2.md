# Phase 2 — The Read Path (browse + play a ready song)

> **Goal:** make `search`, `recent`, `getSong`, `getStems` real — backed by a
> database, a cache, and signed storage URLs — and do the **first frontend cutover**
> so browsing the library and playing an already-separated song run against the real
> backend.

Code: [`../backend/stemme`](../backend/stemme) · Plan: [`../docs/10`](../docs/10-backend-implementation-plan.md) §Phase 2 · Cache design: [`../docs/05`](../docs/05-cache-layer.md) · Storage: [`../docs/04`](../docs/04-storage-layer.md)

---

## 1. Concept: the read path is where three layers meet

A read request for a song touches three collaborators, each with a single job:

```
GET /songs/{id}
      │
      ▼
  service ── 1. cache  (Redis)     "do I already have this manifest?"   ← fast
          ── 2. repo   (Postgres)  "load the song + stems"              ← source of truth
          ── 3. storage(S3/local)  "mint URLs for the audio"            ← bytes live here
```

The **service** ([`services/songs.py`](../backend/stemme/services/songs.py)) orchestrates
them; none of them know about each other. This is the payoff of the ports from Phase 1:
the service depends on a repository *interface*, a cache, and a storage *interface* — not
on Postgres, Redis, or S3 by name.

## 2. Concept: cache-aside, and *what* you cache

[`docs/05`](../docs/05-cache-layer.md)'s headline pattern, now in code
([`cache/cache.py`](../backend/stemme/cache/cache.py),
[`services/songs.py`](../backend/stemme/services/songs.py)):

```
read manifest from cache ──hit──▶ use it
                         └─miss─▶ load from DB ──▶ store manifest in cache ──▶ use it
```

The subtle, important decision: **we cache the manifest (metadata + storage keys), but
NOT the signed URLs.** Signed URLs expire, so caching them would hand out dead links.
Instead we cache the durable part and **mint URLs fresh on every request**
(`_manifest_to_song_out`). We also never cache audio bytes — those belong in storage +
CDN (docs/05 §2). This is the difference between caching *the map* and caching *the
territory*.

### Graceful degradation

The cache **no-ops when Redis isn't configured or is down** — every method quietly
returns `None`/does nothing, so the read path just falls through to Postgres. Correct,
merely uncached. That's why this phase runs in dev with no Redis at all, and why a Redis
outage in prod degrades latency instead of causing errors.

## 3. Concept: one schema, two databases (portable persistence)

We want zero-setup local dev *and* Postgres in prod. The trick is to keep the data layer
**portable**:

- **SQLAlchemy** with portable column types (`Text`/`Float`/`Integer`, app-generated
  string ids) — see [`repositories/tables.py`](../backend/stemme/repositories/tables.py).
  The same ORM models run on SQLite and Postgres.
- [`db.py`](../backend/stemme/db.py) picks the engine from `effective_database_url`:
  your `STEMME_DATABASE_URL` if set, else a local `sqlite:///./stemme_dev.db`.
- Search uses portable `lower(col) LIKE %q%` rather than Postgres-only full-text — the
  GIN index in the migration is a prod optimization, not a correctness dependency.

> **Repository pattern:** [`repositories/sql.py`](../backend/stemme/repositories/sql.py)
> converts ORM rows → **domain objects** (`Song`/`Stem`) at the boundary. Everything
> above it speaks domain, never SQLAlchemy. Swapping the DB, or faking it in tests, is
> contained to this file.

## 4. Concept: storage adapters & making audio playable in dev

The browser needs real, fetchable audio URLs. In prod that's a signed S3/R2 URL; in dev
we have no object store. So we add a second adapter behind the same `ObjectStorage` port:

- [`storage/local_storage.py`](../backend/stemme/storage/local_storage.py) — stores audio
  under a local dir and `signed_url(key)` just returns `http://localhost:8000/media/{key}`.
- [`storage/__init__.py`](../backend/stemme/storage/__init__.py) — `get_storage()` returns
  `LocalStorage` when no S3 creds are present, else `S3Storage`. Same interface either way.
- [`main.py`](../backend/stemme/main.py) mounts those files at `/media` via `StaticFiles`.

**CORS detail worth learning:** the player (wavesurfer) *fetches* audio to draw
waveforms, so the audio response needs `Access-Control-Allow-Origin`. Our `CORSMiddleware`
wraps the whole app — including the `/media` mount — so cross-origin audio fetches from
the `:3000` UI just work. (Verified: `curl -H "Origin: http://localhost:3000" …/media/…`
returns `access-control-allow-origin: http://localhost:3000`.) `StaticFiles` also serves
HTTP range requests, which audio seeking relies on.

## 5. Concept: seed data that mirrors the mock

[`seed.py`](../backend/stemme/seed.py) inserts the *same* library the frontend mock used,
with the *same* stable slug ids (`neon-skyline`, …). Two reasons: deep links keep working
across the cutover, and you can compare real vs mock behavior 1:1. Row insertion (`seed`)
is separated from copying the audio bytes (`scripts/seed_demo.py`) because tests only need
the rows, not the files.

## 6. Concept: incremental cutover (real reads, mock the rest)

The frontend flips per-method, not all-or-nothing. [`real.ts`](../../frontend/lib/api/real.ts)
now implements `search`/`getRecent`/`getSong`/`getStems` with `fetch` — and because the
backend already emits camelCase, responses map straight onto the existing TS types with no
transform. The not-yet-built methods (`uploadSong`, `separate`, `getJob`, `subscribeJob`)
**delegate to an internal `MockApiClient`** so the app stays fully usable while we build
Phases 3–5.

> **Honest limitation:** in real mode, browsing and playing *ready* songs is fully real;
> the upload→split flow still runs on the mock (so a freshly "split" library song won't
> persist to the backend yet). That becomes real in Phases 3–4. The committed default
> stays `NEXT_PUBLIC_API_MODE=mock`; real mode is opt-in until the write path lands.

## 7. What we built — concept → file

| Concept | File |
|---|---|
| Engine/session, sqlite-or-postgres | `stemme/db.py` |
| ORM rows (portable) | `stemme/repositories/tables.py` |
| Repo: rows → domain objects | `stemme/repositories/sql.py` |
| Cache-aside (graceful) | `stemme/cache/cache.py` |
| Local storage adapter + selection | `stemme/storage/local_storage.py`, `storage/__init__.py` |
| Read service (cache+repo+storage) | `stemme/services/songs.py` |
| Real read endpoints | `stemme/api/routers/songs.py` |
| Readiness in /health | `stemme/api/routers/health.py` |
| Static media mount + dev DB init | `stemme/main.py` |
| Seed data + dev seeder | `stemme/seed.py`, `scripts/seed_demo.py` |
| Read-path tests | `tests/test_read_path.py` |
| Frontend cutover | `frontend/lib/api/real.ts` |

## 8. Run & verify

**Backend** (zero external services needed):
```bash
cd backend && source .venv/bin/activate
pip install -e ".[dev]"
python scripts/seed_demo.py             # copies sample audio + inserts demo songs
uvicorn stemme.main:app --reload        # http://localhost:8000
pytest                                  # 9 passed

curl localhost:8000/health              # database: ok, storage: local
curl "localhost:8000/songs/recent?limit=3"
curl localhost:8000/songs/neon-skyline  # status ready, 6 stems with /media/... urls
```

**Frontend against the real backend:**
```bash
cd frontend
echo 'NEXT_PUBLIC_API_MODE=real'                 >  .env.local
echo 'NEXT_PUBLIC_API_BASE_URL=http://localhost:8000' >> .env.local
npm run dev    # open http://localhost:3000 — browse + play "Neon Skyline";
               # the audio streams from the backend's /media.
```

Verified in this phase: `pytest` 9 passed; live `recent`/`search`/`getSong` return the
seeded library with playable URLs; `/media` audio fetch returns 200 + CORS header;
`tsc`/`next build` clean.

## 9. Definition of done / deferred

**Done:** real DB-backed read path with cache-aside + signed/local URLs; demo library
seeded; browse + play a ready song works end-to-end against the backend; tests green.

**Deferred:** uploads + dedup (**Phase 3**), real separation + job status (**Phase 4**),
SSE progress (**Phase 5**), auth/RLS (**Phase 6**). Until then those delegate to the mock
in real mode.

## 10. What's next

**Phase 3 — ingestion:** implement `POST /songs` (stream upload → storage → fingerprint →
dedup → create row), serve `originalUrl` for uploaded sources, and cut over
`uploadSong`. Then the upload flow + "Split This" preview run against the real backend.
