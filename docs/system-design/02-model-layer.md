# 02 — Model Layer

This is the heart of StemMe: the model that turns one mixed waveform into six stems.
This document answers **what model type to use (CNN vs Transformer) and why**, how it
integrates into the Python stack, what hardware it needs, and what the upgrade path
looks like.

---

## 1. The decision in one line

> **Use a pretrained Hybrid Transformer Demucs model — specifically `htdemucs_6s` —
> which is a CNN U-Net *and* a Transformer working together. It is the only mainstream,
> off-the-shelf model that produces exactly the six stems we want (vocals, drums, bass,
> guitar, piano, other).**

We do **not** train our own model for v1. We do **not** pick "CNN or Transformer" — the
state of the art for this task is a **hybrid** of both, and Demucs v4 is exactly that.

## 2. Background: how source separation works

A stereo song is a waveform — amplitude over time. There are two complementary ways a
neural network can "see" audio, and the CNN-vs-Transformer question maps onto them:

| Representation | What the model sees | Strength | Weakness |
|----------------|---------------------|----------|----------|
| **Waveform (time domain)** | Raw samples | Preserves phase; sharp transients (drums) | Long sequences, hard to model pitch directly |
| **Spectrogram (frequency domain)** | STFT magnitude/phase over time–frequency | Pitch/harmonics are explicit (vocals, bass) | Phase reconstruction is lossy |

Different stems are easier in different domains: drums (transients) are cleaner in the
**time** domain; tonal sources (vocals, bass, piano) are cleaner in the **frequency**
domain. The best models use **both**.

## 3. CNN vs Transformer — the real comparison

| | **CNN-based** (e.g. Spleeter, Open-Unmix, classic Demucs) | **Transformer-based** (e.g. attention bottlenecks, RoFormer family) | **Hybrid (Demucs v4)** ✅ |
|---|---|---|---|
| Core idea | Convolutions over spectrogram/waveform (U-Net encoder–decoder) | Self-attention over time–frequency tokens | CNN U-Net **+** cross-domain Transformer in the bottleneck |
| Receptive field | **Local** — sees nearby time/freq only | **Global** — every frame attends to every other | Local features (CNN) + global context (attention) |
| Captures long-range structure (repeated motifs, sustained notes) | Weakly | Strongly | Strongly |
| Captures transients / fine local texture | Strongly | Weaker alone | Strongly |
| Data / compute hunger | Lower | Higher | Higher (but pretrained for us) |
| Separation quality (SDR) | Good (older SOTA) | Very good | **Current practical SOTA for multi-stem** |
| Pretrained **6-stem** weights available? | ❌ (Spleeter maxes at 5 stems) | Mostly 4-stem / vocals-only checkpoints | ✅ **`htdemucs_6s` = 6 stems out of the box** |

**Conclusion:** A pure CNN (e.g. Spleeter) is simpler and faster but lower quality and
caps at 5 stems. A pure Transformer is powerful but the readily available pretrained
checkpoints are 4-stem or vocals/instrumental. The **hybrid** captures the best of both
*and* ships a true 6-stem checkpoint. That combination is why we pick it.

## 4. What "Hybrid Transformer Demucs" actually is

Demucs v4 (`htdemucs*`) is a **U-Net with two parallel branches plus a Transformer at
the bottleneck**:

```
            ┌──────────── Temporal branch (1-D CNN over waveform) ───────────┐
   audio ──▶│ encoder ↓↓↓                                       decoder ↑↑↑  │──▶ stems
            └───────────────────────────────┐      ┌────────────────────────┘
                                     ┌───────▼──────▼────────┐
                                     │  Cross-domain          │
                                     │  Transformer encoder   │  ← self-attention within
                                     │  (self + cross attn)   │    each domain, cross-
                                     └───────▲──────▲────────┘    attention between them
            ┌───────────────────────────────┘      └────────────────────────┐
            │ encoder ↓↓↓                                       decoder ↑↑↑  │
   spec ───▶│ Spectral branch (2-D CNN over STFT spectrogram)                │──▶ stems
            └────────────────────────────────────────────────────────────────┘
```

- The **temporal branch** is a 1-D convolutional U-Net on the raw waveform.
- The **spectral branch** is a 2-D convolutional U-Net on the STFT spectrogram.
- At the innermost (most compressed) layer, a **cross-domain Transformer** applies
  self-attention within each branch and **cross-attention between** them, so the model
  fuses time-domain and frequency-domain evidence with global context.
- Outputs from both branches are summed to produce the final stems.

This is precisely why we don't have to choose CNN *or* Transformer: Demucs v4 is the
engineered answer to "use both."

## 5. The model variants (pick one)

| Model name | Stems | Notes | Use for |
|------------|-------|-------|---------|
| `htdemucs` | 4 (vocals, drums, bass, other) | Default v4 | Not us — too few stems |
| `htdemucs_ft` | 4 | Fine-tuned, ~4× slower, best 4-stem quality | If we ever offer a premium 4-stem mode |
| **`htdemucs_6s`** ✅ | **6 (vocals, drums, bass, guitar, piano, other)** | The 6-source model | **StemMe default** |
| `hdemucs_mmi` | 4 | Hybrid Demucs v3 (no Transformer) | Fallback / comparison |

> ⚠️ **Known limitation to design around:** in `htdemucs_6s` the **piano** (and to a
> lesser extent **guitar**) stem is the weakest — these sources had less training data
> and bleed into `other`. Plan the UI copy and expectations accordingly (label piano/
> guitar as "experimental" or show a quality indicator). This is a property of the
> public model, not our pipeline. See the upgrade path in §9.

## 6. Integration into the Python stack

Demucs is a `pip`-installable Python package built on **PyTorch + torchaudio**. We wrap
it behind a small, framework-agnostic service class so the rest of the system never
imports Demucs directly (makes it swappable — see §9).

```python
# stemme/ml/separator.py
from dataclasses import dataclass
from pathlib import Path

import torch
import torchaudio
from demucs.apply import apply_model
from demucs.pretrained import get_model

STEM_ORDER = ("drums", "bass", "other", "vocals", "guitar", "piano")  # model.sources


@dataclass(frozen=True)
class SeparationResult:
    sample_rate: int
    stems: dict[str, torch.Tensor]  # name -> (channels, samples)


class StemSeparator:
    """Thin, reusable wrapper around the pretrained model.

    Load the model ONCE per worker process (it is heavy). Reuse across jobs.
    """

    def __init__(self, model_name: str = "htdemucs_6s", device: str | None = None):
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.model = get_model(model_name).to(self.device).eval()
        self.sample_rate = self.model.samplerate            # 44100
        self.sources = list(self.model.sources)             # the 6 stem names

    @torch.inference_mode()
    def separate(self, audio_path: Path, *, segment: float | None = None) -> SeparationResult:
        wav, sr = torchaudio.load(str(audio_path))          # (channels, samples)
        wav = self._to_model_format(wav, sr)                # stereo, 44.1 kHz
        ref = wav.mean(0)
        wav = (wav - ref.mean()) / ref.std()                # normalize as Demucs expects

        out = apply_model(
            self.model,
            wav[None],                                      # add batch dim
            device=self.device,
            segment=segment,                                # chunk long audio (see pipeline doc)
            overlap=0.25,
            progress=False,
        )[0]                                                # (sources, channels, samples)

        out = out * ref.std() + ref.mean()                  # denormalize
        stems = {name: out[i].cpu() for i, name in enumerate(self.sources)}
        return SeparationResult(sample_rate=self.sample_rate, stems=stems)

    def _to_model_format(self, wav: torch.Tensor, sr: int) -> torch.Tensor:
        if wav.shape[0] == 1:                               # mono -> stereo
            wav = wav.repeat(2, 1)
        elif wav.shape[0] > 2:                              # downmix >2 channels
            wav = wav[:2]
        if sr != self.sample_rate:
            wav = torchaudio.functional.resample(wav, sr, self.sample_rate)
        return wav.to(self.device)
```

Notes on integration:

- **Load once, reuse.** `get_model()` is expensive (downloads + builds the net). The
  worker constructs one `StemSeparator` at startup and reuses it for every job. Never
  load per-request.
- **CLI escape hatch.** Demucs also ships a CLI (`demucs -n htdemucs_6s track.wav`).
  Useful for spikes/manual runs, but we use the Python API in production for control
  over chunking, progress, and output handling.
- **Warm GPU memory** is the difference between a few-second and a few-minute response.
  The worker keeps the model resident; see [03-inference-pipeline.md](03-inference-pipeline.md).

## 7. Hardware & performance

| Environment | Speed (≈) for a 3–4 min song | Notes |
|-------------|------------------------------|-------|
| Modern GPU (e.g. T4/A10/L4, ~16 GB) | seconds to ~tens of seconds | Target for production |
| CPU only | minutes (often 5–20×+ slower) | Fine for local dev / MVP demo only |

- **VRAM:** `htdemucs_6s` runs comfortably on ~6–8 GB+; control memory with the
  `segment` (chunk length) parameter — smaller segments use less VRAM at a small
  quality/throughput cost.
- **Long audio** is processed in overlapping chunks and stitched; the wrapper exposes
  `segment` and `overlap` for this.
- **Throughput planning:** because we dedup + cache, steady-state GPU load is
  proportional to *unique new tracks*, not total requests. A small GPU pool that
  autoscales on queue depth (down to zero when idle) is the cost-optimal shape.

## 8. Model licensing — verify before commercial launch ⚠️

The Demucs **code** is open source (MIT). The **pretrained weights** were trained on
datasets (e.g. MUSDB18 and additional sources) whose terms can constrain commercial
use. Stem separation also raises **copyright questions about the input songs and the
derived stems** independent of the model license.

**Action items (track in [09](09-roadmap-and-open-questions.md)):**
1. Confirm the license terms of the exact `htdemucs_6s` checkpoint you ship.
2. Get a legal read on storing/serving stems derived from copyrighted recordings.
3. Decide ingestion policy: user-uploaded content only? licensed catalog? See
   [09 §legal](09-roadmap-and-open-questions.md#legal--copyright).

These are **launch blockers to resolve**, not engineering blockers — they don't change
the architecture, but they gate go-live.

## 9. Upgrade path (don't over-build now)

The `StemSeparator` interface (audio path in → `{name: tensor}` out) lets us swap the
model without touching the pipeline, storage, cache, or API. Candidate future upgrades:

- **`htdemucs_ft`** for a higher-quality 4-stem premium tier.
- **RoFormer-class models** (Band-Split / Mel-Band RoFormer) — the more recent SOTA in
  music source separation. Strong for vocals/instrumental; for a true 6-stem product
  you'd likely run an **ensemble** (e.g. a RoFormer for vocals + Demucs for the rest)
  or fine-tune. This improves the weak piano/guitar stems but adds complexity and GPU
  cost — defer until quality is the bottleneck.
- **Ensembling / blending** multiple models per stem for best-in-class output.

> **Recommendation:** Ship `htdemucs_6s` for v1. Revisit RoFormer/ensemble only when
> user feedback says the piano/guitar stems aren't good enough — and gate it behind the
> same `StemSeparator` interface so it's a localized change.

## 10. Decisions captured

- ✅ Pretrained, not self-trained, for v1.
- ✅ Hybrid (CNN + Transformer), via Demucs v4 `htdemucs_6s`.
- ✅ Wrapped behind a `StemSeparator` interface; loaded once per worker.
- ⚠️ Open: piano/guitar quality expectations, and the licensing/copyright review.
