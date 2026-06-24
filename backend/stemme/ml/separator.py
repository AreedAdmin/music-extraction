"""StemSeparator — production wrapper around Demucs htdemucs_6s.

This is the spike (backend/scripts/spike_separate.py) promoted to a reusable
service: load the model once, separate audio into six stems. I/O uses soundfile
and resampling uses torchaudio.functional (no audio-backend dependency), matching
the spike. torch/demucs are imported lazily so importing this module is cheap; the
heavy import only happens when a separator is actually constructed.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass
class SeparationResult:
    sample_rate: int
    # name -> waveform shaped (samples, channels), ready for soundfile.write
    stems: dict[str, np.ndarray]


class StemSeparator:
    def __init__(self, model_name: str = "htdemucs_6s", device: str | None = None):
        import torch
        from demucs.pretrained import get_model

        self._torch = torch
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.model = get_model(model_name).to(self.device).eval()
        self.sample_rate: int = self.model.samplerate
        self.sources: list[str] = list(self.model.sources)

    def separate(self, audio_path: str | Path) -> SeparationResult:
        import soundfile as sf
        import torchaudio
        from demucs.apply import apply_model

        torch = self._torch
        data, sr = sf.read(str(audio_path), dtype="float32", always_2d=True)  # (samples, ch)
        wav = torch.from_numpy(data.T).contiguous()  # (channels, samples)
        if wav.shape[0] == 1:
            wav = wav.repeat(2, 1)
        elif wav.shape[0] > 2:
            wav = wav[:2]
        if sr != self.sample_rate:
            wav = torchaudio.functional.resample(wav, sr, self.sample_rate)

        ref = wav.mean(0)
        wav = (wav - ref.mean()) / (ref.std() + 1e-8)

        with torch.inference_mode():
            out = apply_model(
                self.model,
                wav[None].to(self.device),
                device=self.device,
                overlap=0.25,
                progress=False,
            )[0]
        out = out * ref.std() + ref.mean()

        stems = {
            name: out[i].cpu().numpy().T  # -> (samples, channels)
            for i, name in enumerate(self.sources)
        }
        return SeparationResult(sample_rate=self.sample_rate, stems=stems)
