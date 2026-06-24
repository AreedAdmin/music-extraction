#!/usr/bin/env python3
"""Generate placeholder stem audio for the StemMe frontend demo.

Writes six short mono WAV files to ../public/samples/ — one per stem type, each
with a deliberately distinct timbre so muting/soloing is clearly audible and each
stem renders a recognisably different waveform.

These are SYNTHETIC placeholders for the mock API only. The real backend serves
genuine separated stems (see docs/03-inference-pipeline.md). Stdlib only — no deps.

Usage:
    python3 scripts/gen_samples.py
"""
from __future__ import annotations

import math
import os
import random
import struct
import wave

SR = 44100           # sample rate
DUR = 12.0           # seconds
BPM = 120.0
BEAT = 60.0 / BPM    # seconds per beat
N = int(SR * DUR)
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "samples")

random.seed(42)


def _save(name: str, samples: list[float]) -> None:
    # Normalise to ~0.7 peak, then write 16-bit PCM mono.
    peak = max(1e-9, max(abs(s) for s in samples))
    gain = 0.7 / peak
    frames = bytearray()
    for s in samples:
        v = int(max(-1.0, min(1.0, s * gain)) * 32767)
        frames += struct.pack("<h", v)
    path = os.path.join(OUT_DIR, f"{name}.wav")
    with wave.open(path, "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(bytes(frames))
    print(f"  wrote {os.path.relpath(path)}  ({len(frames)//1024} KB)")


def _env(t: float, attack: float, decay: float) -> float:
    """Simple attack/exponential-decay envelope."""
    if t < 0:
        return 0.0
    if t < attack:
        return t / attack
    return math.exp(-(t - attack) / decay)


def vocals() -> list[float]:
    # Sustained vowel-like tone with vibrato + a couple of harmonics.
    out = []
    base = 392.0  # G4
    for i in range(N):
        t = i / SR
        vib = 1.0 + 0.012 * math.sin(2 * math.pi * 5.5 * t)
        f = base * vib
        s = (math.sin(2 * math.pi * f * t)
             + 0.35 * math.sin(2 * math.pi * 2 * f * t)
             + 0.18 * math.sin(2 * math.pi * 3 * f * t))
        # slow swell
        s *= 0.5 + 0.5 * math.sin(2 * math.pi * 0.15 * t - math.pi / 2)
        out.append(s)
    return out


def drums() -> list[float]:
    # Kick on beats, hat on off-beats, snare on 2 and 4.
    out = [0.0] * N
    n_beats = int(DUR / BEAT)
    for b in range(n_beats):
        start = b * BEAT
        # kick: short low sine thump
        for i in range(int(0.18 * SR)):
            t = i / SR
            idx = int((start + t) * SR)
            if idx < N:
                f = 120.0 * math.exp(-t * 30)
                out[idx] += math.sin(2 * math.pi * f * t) * _env(t, 0.001, 0.08)
        # snare on beats 2 & 4 (every other beat, offset)
        if b % 2 == 1:
            for i in range(int(0.15 * SR)):
                t = i / SR
                idx = int((start + t) * SR)
                if idx < N:
                    out[idx] += (random.uniform(-1, 1)) * _env(t, 0.001, 0.05) * 0.7
        # hats on the off-beat
        for i in range(int(0.04 * SR)):
            t = i / SR
            idx = int((start + BEAT / 2 + t) * SR)
            if idx < N:
                out[idx] += random.uniform(-1, 1) * _env(t, 0.0005, 0.015) * 0.35
    return out


def bass() -> list[float]:
    # Simple two-note riff, soft square wave.
    out = []
    notes = [55.0, 55.0, 82.41, 73.42]  # A1 A1 E2 D2
    for i in range(N):
        t = i / SR
        note = notes[int(t / BEAT) % len(notes)]
        local = (t % BEAT)
        raw = math.sin(2 * math.pi * note * t)
        sq = 0.6 * raw + 0.4 * (1.0 if raw >= 0 else -1.0)
        out.append(sq * _env(local, 0.01, 0.35))
    return out


def guitar() -> list[float]:
    # Arpeggiated chord, plucky with harmonics.
    out = [0.0] * N
    chord = [196.0, 246.94, 293.66, 392.0]  # G B D G
    step = BEAT / 2
    k = 0
    t0 = 0.0
    while t0 < DUR:
        f = chord[k % len(chord)]
        for i in range(int(step * 3 * SR)):
            t = i / SR
            idx = int((t0 + t) * SR)
            if idx < N:
                s = (math.sin(2 * math.pi * f * t)
                     + 0.4 * math.sin(2 * math.pi * 2 * f * t)
                     + 0.2 * math.sin(2 * math.pi * 3 * f * t))
                out[idx] += s * _env(t, 0.004, 0.4) * 0.6
        k += 1
        t0 += step
    return out


def piano() -> list[float]:
    # C-major arpeggio, sharp attack + long decay.
    out = [0.0] * N
    notes = [261.63, 329.63, 392.0, 523.25]  # C4 E4 G4 C5
    step = BEAT
    k = 0
    t0 = 0.0
    while t0 < DUR:
        f = notes[k % len(notes)]
        for i in range(int(step * 4 * SR)):
            t = i / SR
            idx = int((t0 + t) * SR)
            if idx < N:
                s = (math.sin(2 * math.pi * f * t)
                     + 0.5 * math.sin(2 * math.pi * 2 * f * t)
                     + 0.25 * math.sin(2 * math.pi * 3 * f * t))
                out[idx] += s * _env(t, 0.002, 0.7) * 0.5
        k += 1
        t0 += step
    return out


def other() -> list[float]:
    # Ambient pad: stacked detuned sines, slowly evolving.
    out = []
    freqs = [220.0, 277.18, 329.63]  # A C# E
    for i in range(N):
        t = i / SR
        s = 0.0
        for j, f in enumerate(freqs):
            detune = 1.0 + 0.004 * math.sin(2 * math.pi * (0.1 + 0.03 * j) * t)
            s += math.sin(2 * math.pi * f * detune * t)
        s /= len(freqs)
        s *= 0.5 + 0.5 * math.sin(2 * math.pi * 0.08 * t)
        out.append(s)
    return out


GENERATORS = {
    "vocals": vocals,
    "drums": drums,
    "bass": bass,
    "guitar": guitar,
    "piano": piano,
    "other": other,
}


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    print(f"Generating {len(GENERATORS)} stem samples ({DUR:.0f}s @ {SR} Hz) -> {os.path.relpath(OUT_DIR)}")
    buffers: dict[str, list[float]] = {}
    for name, gen in GENERATORS.items():
        buf = gen()
        buffers[name] = buf
        _save(name, buf)
    # "mix" = the original mixed track (sum of all stems) — what the user hears
    # when previewing a song BEFORE splitting it into stems.
    mix = [0.0] * N
    for buf in buffers.values():
        for i, v in enumerate(buf):
            mix[i] += v
    _save("mix", mix)
    print("Done.")


if __name__ == "__main__":
    main()
