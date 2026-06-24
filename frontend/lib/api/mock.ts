import type { ApiClient } from "@/lib/api/client";
import { readyStems, seedSongs, SAMPLE_DURATION_SEC } from "@/lib/api/fixtures";
import type { JobState, SearchResult, Song, UploadAccepted } from "@/lib/types";

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** How long a simulated separation takes, and the initial "queued" lead-in. */
const JOB_DURATION_MS = 7000;
const QUEUED_MS = 900;

interface MockJob {
  id: string;
  songId: string;
  startedAt: number;
  durationMs: number;
  /** Set when we deliberately fail a job (filename contains "fail"). */
  forcedFail: boolean;
  terminal?: "ready" | "failed";
}

/**
 * In-memory implementation of the API. State lives for the life of the SPA
 * session (survives client-side navigation; resets on a full page reload).
 * Job progress is derived from elapsed wall-clock time so both polling
 * (getJob) and streaming (subscribeJob) report consistent values.
 */
export class MockApiClient implements ApiClient {
  private songs = new Map<string, Song>();
  private jobs = new Map<string, MockJob>();
  private activeJobBySong = new Map<string, string>();
  /** fingerprint -> songId, for upload dedup demonstration. */
  private fingerprints = new Map<string, string>();
  private seq = 0;

  constructor() {
    for (const s of seedSongs()) {
      this.songs.set(s.songId, clone(s));
    }
  }

  // ---- search / browse -------------------------------------------------

  async search(query: string, opts?: { limit?: number; offset?: number }): Promise<SearchResult[]> {
    await delay(220);
    const q = query.trim().toLowerCase();
    const limit = opts?.limit ?? 20;
    const offset = opts?.offset ?? 0;
    const all = [...this.songs.values()].filter((s) => {
      if (!q) return true;
      return (
        (s.title ?? "").toLowerCase().includes(q) ||
        (s.artist ?? "").toLowerCase().includes(q)
      );
    });
    return all.slice(offset, offset + limit).map(toSearchResult);
  }

  async getRecent(limit = 8): Promise<SearchResult[]> {
    await delay(180);
    return [...this.songs.values()].slice(0, limit).map(toSearchResult);
  }

  // ---- songs / stems ---------------------------------------------------

  async getSong(songId: string): Promise<Song> {
    await delay(160);
    this.refreshJobForSong(songId);
    const song = this.songs.get(songId);
    if (!song) throw new Error(`song not found: ${songId}`);
    return clone(song);
  }

  async getStems(songId: string): Promise<Song> {
    // Same shape as getSong; in prod this is the cached manifest + signed URLs.
    return this.getSong(songId);
  }

  // ---- ingest / separation --------------------------------------------

  async uploadSong(file: File, meta?: { title?: string; artist?: string }): Promise<UploadAccepted> {
    await delay(400);
    const fingerprint = `${file.name}:${file.size}`;
    const existingId = this.fingerprints.get(fingerprint);
    if (existingId) {
      const existing = this.songs.get(existingId);
      if (existing) {
        return { songId: existing.songId, jobId: "-", status: existing.status, deduped: true };
      }
    }

    const songId = `up-${++this.seq}-${slug(file.name)}`;
    const title = meta?.title ?? prettyName(file.name);
    // Preview the actual uploaded audio before splitting. Object URLs stay valid
    // for the life of the (singleton) session, which is exactly our scope.
    let originalUrl: string | null = null;
    try {
      originalUrl = URL.createObjectURL(file);
    } catch {
      originalUrl = null;
    }
    const song: Song = {
      songId,
      status: "queued",
      title,
      artist: meta?.artist ?? "Your upload",
      durationSec: null,
      originalUrl,
      stems: [],
    };
    this.songs.set(songId, song);
    this.fingerprints.set(fingerprint, songId);

    // Do NOT start separation here — the user triggers it explicitly with the
    // "Split This" button on the song page. We just register the uploaded track.
    return { songId, jobId: "-", status: "queued" };
  }

  async separate(songId: string): Promise<UploadAccepted> {
    await delay(160);
    const song = this.songs.get(songId);
    if (!song) throw new Error(`song not found: ${songId}`);

    if (song.status === "ready") {
      return { songId, jobId: "-", status: "ready", deduped: true };
    }

    const activeId = this.activeJobBySong.get(songId);
    const active = activeId ? this.jobs.get(activeId) : undefined;
    if (active && active.terminal !== "failed") {
      // Already running — re-attach to the in-flight job rather than starting anew.
      return { songId, jobId: active.id, status: this.snapshot(active).status };
    }

    // Dev/testing hook: a song whose title contains "fail" simulates a failure.
    const forcedFail = (song.title ?? "").toLowerCase().includes("fail");
    const job = this.startJob(songId, forcedFail);
    return { songId, jobId: job.id, status: "queued" };
  }

  // ---- jobs ------------------------------------------------------------

  async getJob(jobId: string): Promise<JobState> {
    await delay(80);
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`job not found: ${jobId}`);
    this.advance(job);
    return this.snapshot(job);
  }

  subscribeJob(jobId: string, onUpdate: (state: JobState) => void): () => void {
    const job = this.jobs.get(jobId);
    if (!job) {
      // Surface the error asynchronously so callers can attach handlers first.
      queueMicrotask(() =>
        onUpdate({ jobId, status: "failed", progress: 0, error: "job not found" }),
      );
      return () => {};
    }

    let last = "";
    const tick = () => {
      this.advance(job);
      const snap = this.snapshot(job);
      const key = `${snap.status}:${snap.progress.toFixed(3)}`;
      if (key !== last) {
        last = key;
        onUpdate(snap);
      }
      if (snap.status === "ready" || snap.status === "failed") {
        clearInterval(timer);
      }
    };
    const timer = setInterval(tick, 250);
    queueMicrotask(tick); // emit an immediate first value
    return () => clearInterval(timer);
  }

  // ---- internals -------------------------------------------------------

  private startJob(songId: string, forcedFail: boolean): MockJob {
    const id = `job-${++this.seq}`;
    const job: MockJob = {
      id,
      songId,
      startedAt: Date.now(),
      durationMs: JOB_DURATION_MS,
      forcedFail,
    };
    this.jobs.set(id, job);
    this.activeJobBySong.set(songId, id);
    const song = this.songs.get(songId);
    if (song) song.status = "queued";
    return job;
  }

  /** Recompute a song's status from its active job (used by getSong). */
  private refreshJobForSong(songId: string): void {
    const activeId = this.activeJobBySong.get(songId);
    if (activeId) {
      const job = this.jobs.get(activeId);
      if (job) this.advance(job);
    }
  }

  /** Advance a job's derived state and apply terminal side-effects once. */
  private advance(job: MockJob): void {
    if (job.terminal) return;
    const elapsed = Date.now() - job.startedAt;
    const song = this.songs.get(job.songId);

    if (job.forcedFail && elapsed >= job.durationMs * 0.5) {
      job.terminal = "failed";
      if (song) song.status = "failed";
      return;
    }
    if (elapsed >= job.durationMs) {
      job.terminal = "ready";
      if (song) {
        song.status = "ready";
        song.stems = readyStems();
        song.durationSec = SAMPLE_DURATION_SEC;
      }
      return;
    }
    if (song) song.status = elapsed < QUEUED_MS ? "queued" : "processing";
  }

  private snapshot(job: MockJob): JobState {
    if (job.terminal === "ready") return { jobId: job.id, status: "ready", progress: 1 };
    if (job.terminal === "failed") {
      return { jobId: job.id, status: "failed", progress: 0, error: "Separation failed. Please try again." };
    }
    const elapsed = Date.now() - job.startedAt;
    if (elapsed < QUEUED_MS) return { jobId: job.id, status: "queued", progress: 0 };
    const progress = Math.min(0.99, (elapsed - QUEUED_MS) / (job.durationMs - QUEUED_MS));
    return { jobId: job.id, status: "processing", progress };
  }
}

// ---- helpers -----------------------------------------------------------

function toSearchResult(s: Song): SearchResult {
  return {
    songId: s.songId,
    title: s.title,
    artist: s.artist,
    hasStems: s.status === "ready",
    originalUrl: s.originalUrl,
  };
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function slug(name: string): string {
  return name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "track";
}

function prettyName(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "Untitled upload";
}
