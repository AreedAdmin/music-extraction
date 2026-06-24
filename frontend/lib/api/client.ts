import type {
  JobState,
  SearchResult,
  Song,
  UploadAccepted,
} from "@/lib/types";

/**
 * The API surface the UI codes against. Mirrors docs/07-api-layer.md.
 *
 * Two implementations exist:
 *   - MockApiClient (lib/api/mock.ts)  — fully client-side, default, no backend.
 *   - RealApiClient (lib/api/real.ts)  — talks to the FastAPI backend (TODO).
 *
 * Components NEVER import a concrete client; they call `getApiClient()` from
 * lib/api/index.ts. Swapping mock -> real is a single env flag.
 */
export interface ApiClient {
  /** GET /songs/search — search the library. */
  search(query: string, opts?: { limit?: number; offset?: number }): Promise<SearchResult[]>;

  /** Recent / popular songs for the home screen. */
  getRecent(limit?: number): Promise<SearchResult[]>;

  /** GET /songs/{id} — song metadata + status (+ stems when ready). */
  getSong(songId: string): Promise<Song>;

  /** GET /songs/{id}/stems — manifest + (signed) stream URLs. */
  getStems(songId: string): Promise<Song>;

  /** POST /songs — upload a file. May dedup to an existing track. */
  uploadSong(file: File, meta?: { title?: string; artist?: string }): Promise<UploadAccepted>;

  /**
   * POST /songs/{id}/separate — ensure separation is running for a song.
   * Idempotent: if the song is already ready it returns a dedup/ready result;
   * if a job is already in flight it returns that job; otherwise it starts one.
   */
  separate(songId: string): Promise<UploadAccepted>;

  /** GET /jobs/{id} — one-shot status/progress poll. */
  getJob(jobId: string): Promise<JobState>;

  /**
   * GET /jobs/{id}/events — subscribe to live status/progress (SSE in prod).
   * Calls `onUpdate` on every change and once more on a terminal state.
   * Returns an unsubscribe function.
   */
  subscribeJob(jobId: string, onUpdate: (state: JobState) => void): () => void;
}

export class NotImplementedError extends Error {
  constructor(method: string) {
    super(`RealApiClient.${method} is not implemented yet — the backend has not been built (see docs/07-api-layer.md). Use NEXT_PUBLIC_API_MODE=mock.`);
    this.name = "NotImplementedError";
  }
}
