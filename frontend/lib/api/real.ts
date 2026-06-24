import { type ApiClient } from "@/lib/api/client";
import type { JobState, SearchResult, Song, UploadAccepted } from "@/lib/types";

/**
 * Client for the real FastAPI backend (docs/07, docs/10). As of backend Phase 5
 * the ENTIRE contract is real — reads, upload, separation, and live progress.
 * The backend returns the camelCase shapes in lib/types.ts, so responses map
 * straight onto our types with no transform.
 *
 * (The MockApiClient still exists for NEXT_PUBLIC_API_MODE=mock — the offline,
 * no-backend experience — but this client no longer depends on it.)
 */
export class RealApiClient implements ApiClient {
  private readonly base: string;

  constructor(baseUrl: string) {
    this.base = baseUrl.replace(/\/$/, "");
  }

  private async getJson<T>(path: string): Promise<T> {
    return this.toJson<T>(await fetch(`${this.base}${path}`, { headers: { Accept: "application/json" } }));
  }

  private async toJson<T>(res: Response): Promise<T> {
    if (!res.ok) {
      let detail = res.statusText;
      try {
        detail = (await res.json()).detail ?? detail;
      } catch {
        /* non-JSON error body */
      }
      throw new Error(`${res.status} ${detail}`);
    }
    return res.json() as Promise<T>;
  }

  // ---- reads ----------------------------------------------------------
  search(query: string, opts?: { limit?: number; offset?: number }): Promise<SearchResult[]> {
    const p = new URLSearchParams({ q: query });
    if (opts?.limit != null) p.set("limit", String(opts.limit));
    if (opts?.offset != null) p.set("offset", String(opts.offset));
    return this.getJson<SearchResult[]>(`/songs/search?${p.toString()}`);
  }

  getRecent(limit = 12): Promise<SearchResult[]> {
    return this.getJson<SearchResult[]>(`/songs/recent?limit=${limit}`);
  }

  getSong(songId: string): Promise<Song> {
    return this.getJson<Song>(`/songs/${encodeURIComponent(songId)}`);
  }

  getStems(songId: string): Promise<Song> {
    return this.getJson<Song>(`/songs/${encodeURIComponent(songId)}/stems`);
  }

  // ---- ingestion + separation ----------------------------------------
  async uploadSong(file: File, _meta?: { title?: string; artist?: string }): Promise<UploadAccepted> {
    const form = new FormData();
    form.append("file", file);
    return this.toJson<UploadAccepted>(await fetch(`${this.base}/songs`, { method: "POST", body: form }));
  }

  async separate(songId: string): Promise<UploadAccepted> {
    return this.toJson<UploadAccepted>(
      await fetch(`${this.base}/songs/${encodeURIComponent(songId)}/separate`, { method: "POST" }),
    );
  }

  getJob(jobId: string): Promise<JobState> {
    return this.getJson<JobState>(`/jobs/${encodeURIComponent(jobId)}`);
  }

  // ---- live progress (SSE) -------------------------------------------
  subscribeJob(jobId: string, onUpdate: (state: JobState) => void): () => void {
    const es = new EventSource(`${this.base}/jobs/${encodeURIComponent(jobId)}/events`);
    es.onmessage = (e) => {
      let state: JobState;
      try {
        state = JSON.parse(e.data);
      } catch {
        return;
      }
      onUpdate(state);
      // Server closes the stream on a terminal state; close our side too so the
      // browser doesn't auto-reconnect and replay it.
      if (state.status === "ready" || state.status === "failed") es.close();
    };
    es.onerror = () => es.close();
    return () => es.close();
  }
}
