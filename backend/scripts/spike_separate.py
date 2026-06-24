#!/usr/bin/env python3
"""Phase 0 spike — validate 6-stem separation with Demucs `htdemucs_6s`.

Loads the pretrained Hybrid Transformer Demucs model, separates one input track
into its six stems (vocals, drums, bass, guitar, piano, other), writes them to an
output dir, and reports wall-clock latency. This is a THROWAWAY validation script
(docs/10 Phase 0) — production wraps the same model in stemme/ml/StemSeparator
(docs/02 §6).

I/O uses `soundfile` (not torchaudio's IO backends) to avoid backend-availability
issues across platforms; resampling uses `torchaudio.functional` (pure tensor op,
no IO backend needed).

Usage:
    python scripts/spike_separate.py [INPUT_AUDIO] [--model htdemucs_6s]
                                     [--device cpu|mps|cuda] [--out spike_output]

Defaults INPUT_AUDIO to the repo's synthetic mix so it runs offline:
    ../frontend/public/samples/mix.wav
"""
from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch

HERE = Path(__file__).resolve().parent
DEFAULT_INPUT = HERE.parent.parent / "frontend" / "public" / "samples" / "mix.wav"
DEFAULT_OUT = HERE.parent / "spike_output"


def pick_device(requested: str) -> str:
    if requested != "auto":
        return requested
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def load_audio(path: Path, target_sr: int) -> tuple[torch.Tensor, float]:
    """Return (wav[channels, samples] float32, duration_seconds), stereo @ target_sr."""
    import torchaudio  # local import: only needed for the functional resampler

    data, sr = sf.read(str(path), dtype="float32", always_2d=True)  # (samples, channels)
    wav = torch.from_numpy(data.T).contiguous()  # (channels, samples)
    duration = wav.shape[1] / sr

    # Demucs expects stereo.
    if wav.shape[0] == 1:
        wav = wav.repeat(2, 1)
    elif wav.shape[0] > 2:
        wav = wav[:2]

    if sr != target_sr:
        wav = torchaudio.functional.resample(wav, sr, target_sr)

    return wav, duration


def main() -> int:
    parser = argparse.ArgumentParser(description="Demucs htdemucs_6s separation spike")
    parser.add_argument("input", nargs="?", default=str(DEFAULT_INPUT), help="input audio file")
    parser.add_argument("--model", default="htdemucs_6s")
    parser.add_argument("--device", default="auto", choices=["auto", "cpu", "mps", "cuda"])
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--segment", type=float, default=None, help="chunk length (s) to bound memory")
    args = parser.parse_args()

    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    input_path = Path(args.input)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    device = pick_device(args.device)

    print(f"input : {input_path}")
    print(f"model : {args.model}")
    print(f"device: {device}")
    print("-" * 56)

    # 1) Load model (downloads weights on first run).
    t0 = time.perf_counter()
    model = get_model(args.model)
    model.to(device).eval()
    load_s = time.perf_counter() - t0
    sources = list(model.sources)
    print(f"loaded model in {load_s:.1f}s — sources: {sources}")

    # 2) Load + prep audio.
    wav, duration = load_audio(input_path, model.samplerate)
    ref = wav.mean(0)
    wav = (wav - ref.mean()) / (ref.std() + 1e-8)  # Demucs-style normalization
    print(f"audio : {duration:.1f}s @ {model.samplerate} Hz, stereo")

    # 3) Separate.
    t0 = time.perf_counter()
    with torch.inference_mode():
        out = apply_model(
            model,
            wav[None].to(device),
            device=device,
            segment=args.segment,
            overlap=0.25,
            progress=True,
        )[0]
    infer_s = time.perf_counter() - t0
    out = out * ref.std() + ref.mean()  # denormalize

    # 4) Write stems.
    for name, source in zip(sources, out):
        dest = out_dir / f"{name}.wav"
        sf.write(str(dest), source.cpu().numpy().T, model.samplerate)
        print(f"  wrote {dest.relative_to(out_dir.parent)}")

    rtf = infer_s / duration if duration else float("nan")
    print("-" * 56)
    print(f"inference: {infer_s:.1f}s for {duration:.1f}s of audio  (RTF {rtf:.2f}x)")
    print(f"~ {infer_s / (duration / 60):.0f}s per minute of audio on {device}")
    print(f"stems written to: {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
