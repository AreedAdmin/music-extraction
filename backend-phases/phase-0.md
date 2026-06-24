# Phase 0 — The Model Spike

> **Goal:** prove the single riskiest assumption — *"a pretrained model can split a
> song into the six stems we need, fast enough"* — before building any infrastructure.

Code: [`../backend/scripts/spike_separate.py`](../backend/scripts/spike_separate.py) ·
Plan: [`../docs/10`](../docs/10-backend-implementation-plan.md) §Phase 0 ·
Model design: [`../docs/02`](../docs/02-model-layer.md)

---

## 1. Concept: spike the riskiest thing first

A **spike** (a.k.a. a tracer bullet) is a small, throwaway experiment whose only job is
to retire a risk or answer a question. You write it knowing you'll delete it.

For StemMe, almost everything (FastAPI, Postgres, Redis, queues) is well-trodden — low
risk. The genuinely uncertain part is the **machine-learning core**: does an
off-the-shelf model actually produce *six* good stems, and is it fast enough to build a
product around? If the answer were "no," every other phase would be wasted. So we test
that **first**, in isolation, with zero infrastructure.

> Rule of thumb: order your work by *risk*, not by *architecture layers*. Build the
> scary unknown as a 50-line script before you build the comfortable knowns.

## 2. Concept: what 6-stem separation actually is

A song is a single mixed waveform. **Source separation** uses a neural network to split
it back into its instrument tracks ("stems"). We need six: vocals, drums, bass, guitar,
piano, other.

We use **Demucs `htdemucs_6s`** — a *Hybrid Transformer Demucs* model that combines a
CNN U-Net (over both the waveform and the spectrogram) with a Transformer in the middle.
It's the only mainstream *pretrained* model that emits exactly these six stems. The full
"why CNN vs Transformer" reasoning is in [`docs/02`](../docs/02-model-layer.md); for the
spike we just need to confirm it works.

## 3. What the spike does (walkthrough)

The script is deliberately linear so each step is legible:

```
load model (once)  →  load audio  →  normalize  →  apply_model  →  denormalize  →  write 6 stems
```

Key implementation choices and *why*:

- **Load the model once.** `get_model("htdemucs_6s")` builds the network and fetches
  weights. It's expensive, so production will keep one instance resident per worker
  (Phase 4). The spike previews that pattern.
- **I/O via `soundfile`, resampling via `torchaudio.functional`.** torchaudio's *file*
  backends vary by platform and are a common source of "works on my machine" pain. We
  sidestep that: read/write WAV with `soundfile`, and resample with
  `torchaudio.functional.resample` — a pure tensor op that needs no audio backend.
- **Normalize → infer → denormalize.** Demucs expects input normalized by the mix's mean
  and std; we reverse it on the output. This is a small but real correctness detail that
  carries into the production `StemSeparator`.
- **Report Real-Time Factor (RTF).** `RTF = inference_seconds / audio_seconds`. RTF < 1
  means *faster than real time*. It's the number you use to size hardware and estimate
  cost, so the spike measures it explicitly.

## 4. Concept: Real-Time Factor, and why we measure it

If separating 12 s of audio takes 4.3 s, RTF = 0.36 → it processes ~2.8 s of audio per
wall-clock second, i.e. **~21 s of compute per minute of song**. That single ratio lets
you answer product questions: *How long will a 3.5-minute track take? (~75 s.) How many
GPUs for N songs/hour? What does it cost?* Measuring it now means later capacity planning
is arithmetic, not guesswork.

## 5. Results (this machine, CPU)

| Metric | Value |
|---|---|
| Model | `htdemucs_6s`, 52.4 MB checkpoint, ~3 s load |
| Sources | `drums, bass, other, vocals, guitar, piano` ✅ |
| Input | synthetic 12 s mix (`frontend/public/samples/mix.wav`) |
| Output | 6 stems, 12 s / 44.1 kHz / stereo, real signal |
| Inference | 4.3 s → **RTF 0.36×** → ~21 s/min (CPU) |

**Takeaways that shape later phases:**
- ✅ Model choice confirmed; it runs out of the box.
- ✅ **CPU is fine for dev/MVP** (~75 s/song). Production prefers GPU for throughput, but
  we're not blocked.
- ✅ The `apply_model` + `soundfile` pattern becomes `stemme/ml/StemSeparator` in Phase 4.
- ⚠️ **Quality not yet judged** — synthetic tones validate the *pipeline*, not separation
  *quality*. Re-run on a real song (and listen to guitar/piano, the weak stems) before
  trusting it.

## 6. Run it

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-spike.txt          # torch + torchaudio + demucs (large)
python scripts/spike_separate.py --device cpu   # → backend/spike_output/*.wav
# Try a real song:
python scripts/spike_separate.py ~/Music/song.mp3 --device cpu
```

## 7. Definition of done / what's deferred

**Done:** the model produces six valid stems and we know the CPU latency. Risk retired.

**Deferred (on purpose):** quality tuning, chunking long audio, output encoding (mp3/
flac), GPU, and wrapping it as a reusable service — all of that belongs to the real
pipeline in **Phase 4**, not the spike.

## 8. What's next

[Phase 1](phase-1.md): stand up the FastAPI skeleton that already speaks the frontend's
API contract, with clean seams for storage/cache/DB — still no ML, so it stays fast to
build and reason about.
