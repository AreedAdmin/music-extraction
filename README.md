# StemMe

**Upload a song, get back six isolated stems — vocals, drums, bass, guitar, piano, and everything else — playable and downloadable in the browser.**

StemMe runs [Demucs `htdemucs_6s`](https://github.com/facebookresearch/demucs) behind a FastAPI backend and a Next.js multitrack player. Separate once, cache forever: identical tracks are deduplicated by content fingerprint so the (expensive) ML inference never runs twice on the same audio.

```
"I want the isolated vocals + drums from this song."
        │
        ▼
  upload or search  →  separate once  →  stream stems instantly, forever
```

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Quick start: full stack](#quick-start-full-stack)
  - [Frontend only, no backend](#frontend-only-no-backend)
  - [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Authors](#authors)
- [License](#license)

## Features

| | |
|---|---|
| 🎚️ **6-stem separation** | Vocals, drums, bass, guitar, piano, other — via Demucs `htdemucs_6s` |
| 🔁 **Separate once, serve forever** | Content-fingerprint dedup means a track is never re-processed |
| 🎧 **In-browser multitrack player** | Per-stem mute/solo/volume, synced playback, waveform scrubbing |
| ⬇️ **Per-stem download** | Grab any isolated stem as a WAV |
| 🧪 **Runs with zero external services** | SQLite + local disk storage + an in-process worker thread out of the box — no Postgres, Redis, or object store required for local dev |
| 🔌 **Swappable infrastructure** | Storage (local / S3-compatible) and the job queue (in-process thread / Redis+RQ) are both config-flag switches, not code changes |

## Tech stack

| Layer | Choice |
|---|---|
| ML model | PyTorch + [Demucs](https://github.com/facebookresearch/demucs) `htdemucs_6s` |
| Backend API | FastAPI + SQLAlchemy |
| Database | Postgres (Supabase) in production, SQLite file for local dev |
| Object storage | S3-compatible (Supabase Storage / Cloudflare R2) in production, local disk for dev |
| Job queue | Redis + RQ in production, an in-process daemon thread for dev |
| Frontend | Next.js 14 (App Router) + TypeScript + Tailwind CSS |
| Playback | [wavesurfer.js](https://wavesurfer.xyz/) |

## Architecture

```
Browser  ──HTTP──▶  FastAPI  ──cache-aside──▶  Redis*
                       │
                       ├──enqueue──▶  Queue*  ──▶  Worker  ──▶  Demucs (PyTorch)
                       │                                          │
                       └──metadata──▶  Postgres/SQLite            └──▶  Object storage
                                                                          (local disk / S3)
```
<sub>*Redis and the queue are only used when `STEMME_REDIS_URL` is set — see [Configuration](#configuration).</sub>

Two request paths drive the whole design:

- **Fast path** (stems already exist): the API reads the cached manifest and returns signed URLs — no GPU/CPU inference touched.
- **Slow path** (first time seeing this track): the API enqueues a `SeparationJob`, a worker runs Demucs, uploads six stems, and marks the song `ready`. The UI polls (or subscribes to SSE) for progress.

The full design rationale, data model, and API contract are documented in [`docs/system-design/`](docs/system-design/README.md) — see [Documentation](#documentation) below.

## Project structure

```
backend/            FastAPI app, domain models, ML separator, worker (see backend/README.md)
frontend/           Next.js app (see frontend/README.md)
docs/system-design/  Architecture, data model, API contract, roadmap
backend-phases/      Phased implementation notes for the backend build-out
dev.sh               One-command launcher for backend + frontend together
```

## Getting started

### Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| [Node.js](https://nodejs.org/) | 18.17+ (20 LTS recommended) | Frontend |
| [Python](https://www.python.org/) | 3.10+ (3.11 recommended) | Backend |

No database, Redis, or object-storage account is required to run StemMe locally.

### Quick start: full stack

The default path: a real backend performing real separation, driving the real frontend.

```bash
git clone <this-repo-url>
cd music-extraction

# One-time setup — backend
cd backend
python3 -m venv .venv
./.venv/bin/pip install -e '.[dev,worker]'   # [worker] pulls in PyTorch + Demucs (large download)
cd ..

# One-time setup — frontend
cd frontend
npm install
cd ..

# Launch both
./dev.sh
```

`dev.sh` seeds a small demo library on first run, then starts:

- Backend — **http://localhost:8000**
- Frontend — **http://localhost:3000** (pointed at the real backend)

Press `Ctrl+C` to stop both. Open the frontend, upload a track, and press **Split This** to try it end to end.

### Frontend only, no backend

Want to explore the UI — search, upload, the multitrack player — without installing Python or any ML dependencies at all? The frontend ships with a full in-browser mock API.

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:3000**. Uploads, separation progress, and the player all work against fixture data and simulated jobs — nothing leaves the browser.

### Configuration

Local dev needs no configuration out of the box. Set things up further only if you need to:

| I want to... | Do this |
|---|---|
| Just run it locally (default) | Nothing — SQLite, local disk storage, and an in-process worker are used automatically |
| Point a standalone frontend at a real backend | Set `NEXT_PUBLIC_API_MODE=real` — see [`frontend/README.md`](frontend/README.md#mock-vs-real-backend) (`./dev.sh` already does this for you) |
| Connect real Postgres, Redis, or S3-compatible storage | Copy `backend/.env.example` to `backend/.env` and fill in credentials — see [`backend/README.md`](backend/README.md) |

## Troubleshooting

- **Port already in use (`8000` or `3000`)** — something else is already running there; stop it or edit the ports in `dev.sh`.
- **First separation is slow** — the first job downloads the Demucs model weights and runs on CPU unless CUDA is available.
- **Backend dependency or ML setup issues** — see [`backend/README.md`](backend/README.md).

## Documentation

- [`docs/system-design/`](docs/system-design/README.md) — the design source of truth: architecture, model choice, inference pipeline, storage/cache layers, data model, API contract, UI design, and roadmap
- [`backend/README.md`](backend/README.md) — backend-specific notes
- [`frontend/README.md`](frontend/README.md) — frontend-specific notes
- [`backend-phases/`](backend-phases/README.md) — phased implementation log for the backend build-out

## Contributing

Interested in working on StemMe itself, rather than just running it? Here's a dev-oriented setup.

**Run the backend standalone**, with autoreload and interactive API docs:

```bash
cd backend
python3 -m venv .venv
./.venv/bin/pip install -e '.[dev,worker]'
./.venv/bin/uvicorn stemme.main:app --reload --port 8000
```

Swagger UI is then at **http://localhost:8000/docs**; smoke-test the API directly with:

```bash
curl http://localhost:8000/health
curl -X POST http://localhost:8000/songs -F "file=@/path/to/song.wav;type=audio/wav"
curl -X POST http://localhost:8000/songs/<songId>/separate
curl http://localhost:8000/jobs/<jobId>
```

**Useful scripts:**

| Backend (`cd backend`) | What |
|---|---|
| `./.venv/bin/pytest` | Run the test suite |
| `./.venv/bin/python scripts/seed_demo.py` | Seed the demo library |

| Frontend (`cd frontend`) | What |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | Next.js lint |
| `npm run gen:samples` | Regenerate placeholder stem audio used by the mock API |

**Before opening a PR:**

1. Fork the repo and create a branch off `main` (`fix/...`, `feat/...`).
2. Keep backend and frontend changes in separate commits where practical.
3. Run `./.venv/bin/pytest` (backend) and `npm run typecheck && npm run lint` (frontend).
4. Open a pull request describing what changed, why, and how you verified it.

## Authors

- [Rohit Ravi](https://github.com/rora00)
- [Shehab Hassani](https://github.com/AreedAdmin)

## License

MIT — see [`LICENSE`](LICENSE).
