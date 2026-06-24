#!/usr/bin/env bash
#
# Run StemMe end-to-end in dev with ONE command:
#   - FastAPI backend  on http://localhost:8000
#   - Next.js frontend on http://localhost:3000 (pointed at the real backend)
#
# First run auto-seeds the demo library. Ctrl+C stops both.
#
# NOTE: if you only want the app (no backend), you don't need this — the frontend
# runs standalone against its mock API:   cd frontend && npm run dev
#
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# --- preflight ---------------------------------------------------------
if [ ! -x "$ROOT/backend/.venv/bin/uvicorn" ]; then
  echo "✗ backend not set up. Run:"
  echo "    cd backend && python3 -m venv .venv && ./.venv/bin/pip install -e '.[dev]'"
  exit 1
fi
if [ ! -d "$ROOT/frontend/node_modules" ]; then
  echo "✗ frontend deps missing. Run:  cd frontend && npm install"
  exit 1
fi

# First-run convenience: seed the demo library once (marker survives across DBs/
# storage backends, so we don't re-upload to a remote bucket on every launch).
if [ ! -f "$ROOT/backend/.seeded" ]; then
  echo "▶ seeding demo library…"
  ( cd "$ROOT/backend" && ./.venv/bin/python scripts/seed_demo.py ) && touch "$ROOT/backend/.seeded"
fi

# --- start both --------------------------------------------------------
echo "▶ backend   http://localhost:8000"
( cd "$ROOT/backend" && exec ./.venv/bin/uvicorn stemme.main:app --port 8000 ) &
BACK=$!

echo "▶ frontend  http://localhost:3000  (real backend)"
(
  cd "$ROOT/frontend" \
    && NEXT_PUBLIC_API_MODE=real \
       NEXT_PUBLIC_API_BASE_URL=http://localhost:8000 \
       exec ./node_modules/.bin/next dev
) &
FRONT=$!

# Stop both together on Ctrl+C / exit.
trap 'echo; echo "stopping…"; kill "$BACK" "$FRONT" 2>/dev/null || true' INT TERM EXIT
wait
