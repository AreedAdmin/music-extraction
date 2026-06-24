# StemMe — Backend

Python backend for StemMe. Built in phases per
[`../docs/10-backend-implementation-plan.md`](../docs/10-backend-implementation-plan.md).
It implements the API contract the frontend already codes against
(`frontend/lib/api/client.ts`), so it slots in as the `RealApiClient`.

## Status: Phase 0 — model spike

Validates 6-stem separation with Demucs `htdemucs_6s` before any infra is built.

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-spike.txt        # pulls torch + torchaudio (large)
python scripts/spike_separate.py             # separates the repo's sample mix
```

- Default input is the repo's synthetic 12 s mix (`frontend/public/samples/mix.wav`),
  so it runs offline. Pass any audio file as the first arg to try a real song.
- First run downloads the `htdemucs_6s` weights (~hundreds of MB).
- Output stems are written to `backend/spike_output/` (gitignored).
- Default device is auto (cuda → mps → cpu); force with `--device cpu`.

Findings (latency/quality) are recorded in
[`../docs/10-backend-implementation-plan.md`](../docs/10-backend-implementation-plan.md) §7.

## What's next

Phase 1+ builds the FastAPI app, Supabase schema, storage/cache layers, and the
async separation worker. See the plan doc for the full sequence and the
frontend-cutover point for each phase.
