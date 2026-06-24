# 08 — UI Design

The UI has one job: let a user **get a song in, watch it separate, and play/solo/
download the six stems** — with the fast path feeling instant and the slow path feeling
calm and informative.

---

## 1. A note on "Python for the project"

The backend, ML, and workers are all Python — that's settled. The **browser audio
player is the one place JavaScript is effectively unavoidable**: multitrack synchronized
playback with per-stem mute/solo/volume and waveform scrubbing is done with the Web
Audio API (via libraries like `wavesurfer.js`). So the realistic split is:

| Phase | UI approach | Stays Pythonic? |
|-------|-------------|-----------------|
| **MVP / demo** | **Gradio** or **Streamlit** (pure Python) — upload, separate, basic audio playback | ✅ Almost entirely Python |
| **MVP+ / internal** | **FastAPI + Jinja2 templates + HTMX** + `wavesurfer.js` sprinkled in | ✅ Mostly Python, minimal JS |
| **Production** | **Next.js/React** SPA calling the FastAPI API + `wavesurfer.js` | ❌ JS frontend, Python backend |

**Recommendation:** prototype the whole flow in **Gradio** to validate separation + UX
quickly (it can render audio players and handle uploads in a few lines of Python), then
build the real product UI as a **FastAPI + HTMX** app (keeps you in Python) or a
**Next.js** SPA if you want the richest player experience. Either way the API layer
([07](07-api-layer.md)) is identical, so the frontend choice isn't locked in.

## 2. Core screens

```
┌─────────────────────────────────────────────────────────────────┐
│  StemMe                                          [account ▾]      │
├─────────────────────────────────────────────────────────────────┤
│   ┌──────────────────────────────────────────────────────────┐   │
│   │  🔎  Search the library…              [ Upload a song ⤴ ] │   │   ← 1. Home / Search
│   └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│   Recent / popular                                                │
│   ┌────────────┐ ┌────────────┐ ┌────────────┐                   │
│   │ Song A  ✅ │ │ Song B  ✅ │ │ Song C  ⏳ │   ✅ = stems ready │
│   └────────────┘ └────────────┘ └────────────┘   ⏳ = will process │
└─────────────────────────────────────────────────────────────────┘
```

1. **Home / Search** — search box + upload button + recent/popular tracks. Each result
   shows whether stems already exist (`has_stems` from the API) so the user knows if
   it's instant or will take a moment.
2. **Upload / Ingest** — drag-and-drop, shows validation (format, length) and dedup
   ("we already have this — opening stems").
3. **Processing** — progress while the slow path runs.
4. **Stem Player** — the payoff screen.

## 3. The stem player (the centerpiece)

```
┌─────────────────────────────────────────────────────────────────┐
│  Song A — Artist                                  [ Download ▾ ]  │
├─────────────────────────────────────────────────────────────────┤
│  ▶  00:42 / 03:18    ──────────●───────────────────  🔊──────    │
├─────────────────────────────────────────────────────────────────┤
│  Vocals   [≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈]   [M] [S]  vol ──────●──     │
│  Drums    [≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈]   [M] [S]  vol ──────●──     │
│  Bass     [≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈]   [M] [S]  vol ──────●──     │
│  Guitar*  [≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈]   [M] [S]  vol ──────●──     │
│  Piano*   [≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈]   [M] [S]  vol ──────●──     │
│  Other    [≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈]   [M] [S]  vol ──────●──     │
├─────────────────────────────────────────────────────────────────┤
│  * guitar & piano are experimental — quality varies (see model)  │
└─────────────────────────────────────────────────────────────────┘
        [M] = mute   [S] = solo
```

Player requirements:
- **6 synchronized tracks**, one transport (play/pause/seek) controlling all.
- Per-stem **mute**, **solo**, and **volume**.
- A **waveform** per stem (scrub by clicking).
- **Download** per stem (lossless) and "download all" (zip), via signed URLs.
- Honest labelling of **guitar/piano as experimental** — per the known model limitation
  in [02 §5](02-model-layer.md#5-the-model-variants-pick-one). Optionally show a
  confidence/quality hint.

Implementation: `wavesurfer.js` (multitrack) over the Web Audio API; load each stem from
its signed CDN URL ([05](05-cache-layer.md)). Streaming format (mp3/opus) for playback,
lossless (flac) for downloads ([04](04-storage-layer.md)).

## 4. State handling per screen

### Processing state
```
┌─────────────────────────────────────────────┐
│   Separating "Song A"…                        │
│   ████████████████░░░░░░░░░  64%              │
│   Extracting 6 stems with htdemucs_6s         │
│   This usually takes a moment ⏳              │
└─────────────────────────────────────────────┘
```
Driven by **SSE** from `/jobs/{id}/events` ([07 §6](07-api-layer.md#6-progress-streaming))
with a polling fallback. Show `queued → processing(%) → ready`. On `ready`, transition
straight into the player.

### Error / failed state
- Friendly message + a **Retry** button (re-enqueues). Never a dead end or an infinite
  spinner. Distinguish "unsupported file" (user fixable) from "separation failed"
  (retry).

### Empty / fast-hit states
- Search hit with `has_stems = true` → clicking opens the player instantly (fast path).
- Search hit with `has_stems = false` → clicking kicks off separation (processing state).

## 5. End-to-end UX flow

```mermaid
flowchart TD
    A[Home: search or upload] --> B{Already separated?}
    B -- yes (dedup/has_stems) --> P[Stem Player ▶]
    B -- no --> C[Upload/select → 202 job]
    C --> D[Processing screen + SSE progress]
    D -- ready --> P
    D -- failed --> E[Error + Retry]
    E --> C
    P --> F[Mute / Solo / Volume / Download]
```

## 6. Design principles

- **Make the fast path feel instant.** If stems exist, never show a spinner longer than
  a page transition — the manifest + signed URLs come from cache.
- **Make the slow path feel honest.** Real progress, an ETA-ish hint, and clear
  next-state transitions beat an opaque spinner.
- **Set expectations on stem quality.** Guitar/piano are experimental; say so rather
  than letting users assume a bug.
- **Keep secrets server-side.** The browser only ever sees short-lived signed URLs and a
  JWT — never storage credentials.
- **Accessibility:** keyboard transport controls, ARIA labels on mute/solo, sufficient
  contrast on waveforms.

## 7. What the UI talks to

The UI only ever calls the API in [07-api-layer.md](07-api-layer.md):
`search`, `POST /songs`, `/jobs/{id}/events`, `/songs/{id}/stems`. It has no direct
knowledge of Demucs, Redis, Postgres, or the storage backend — which is exactly why the
backend can evolve (model upgrade, R2 migration) without touching the frontend.
