// Domain + API types for the StemMe frontend.
// These mirror the backend contract documented in:
//   docs/06-data-model.md  (domain objects)
//   docs/07-api-layer.md   (API request/response schemas)
// Keep this file in sync with those docs — it is the single source of truth the
// UI codes against, regardless of whether the mock or real API is wired in.

/** The six stems produced by htdemucs_6s (docs/02-model-layer.md). */
export type StemType = "vocals" | "drums" | "bass" | "guitar" | "piano" | "other";

export const STEM_TYPES: readonly StemType[] = [
  "vocals",
  "drums",
  "bass",
  "guitar",
  "piano",
  "other",
] as const;

/** Lifecycle of a song / separation job (docs/03-inference-pipeline.md §5). */
export type SongStatus = "queued" | "processing" | "ready" | "failed";

export type SongSource = "upload" | "library";

/** One separated stem as returned by the API (docs/07 StemOut). */
export interface Stem {
  type: StemType;
  /** Streaming URL (short-lived signed URL in prod). May be null until ready. */
  url: string | null;
  /** Optional lossless download URL. */
  downloadUrl?: string | null;
  format: string; // "mp3" | "opus" | "flac" | "wav"
}

/** A song + its stems (docs/07 SongOut / the cached manifest). */
export interface Song {
  songId: string;
  status: SongStatus;
  title: string | null;
  artist: string | null;
  durationSec: number | null;
  /**
   * URL of the original mixed track (the source audio), so it can be previewed
   * before separation. In prod this is a short-lived signed URL for the stored
   * source (docs/04-storage-layer.md `sources/{song_id}`); may be null if absent.
   */
  originalUrl: string | null;
  stems: Stem[];
}

/** A single search hit (docs/07 SearchResult). */
export interface SearchResult {
  songId: string;
  title: string | null;
  artist: string | null;
  /** Whether stems already exist — true => fast path, false => will separate. */
  hasStems: boolean;
  /** URL of the original track, so it can be previewed straight from a result. */
  originalUrl: string | null;
}

/** Response from POST /songs and POST /songs/{id}/separate (docs/07 UploadAccepted). */
export interface UploadAccepted {
  songId: string;
  jobId: string;
  status: SongStatus;
  /** True when an identical track already existed (dedup hit — no job ran). */
  deduped?: boolean;
}

/** Job status/progress (docs/07 GET /jobs/{id}). */
export interface JobState {
  jobId: string;
  status: SongStatus;
  progress: number; // 0..1
  error?: string | null;
}
