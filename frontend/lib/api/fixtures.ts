import type { Song, Stem, StemType } from "@/lib/types";
import { STEM_TYPES } from "@/lib/types";

/** Length of the generated placeholder samples (see scripts/gen_samples.py). */
export const SAMPLE_DURATION_SEC = 12;

/** The original mixed track preview (sum of all stems). */
export const ORIGINAL_MIX_URL = "/samples/mix.wav";

/** Build the six-stem set pointing at the bundled placeholder audio. */
export function readyStems(): Stem[] {
  return STEM_TYPES.map((type: StemType) => ({
    type,
    url: `/samples/${type}.wav`,
    downloadUrl: `/samples/${type}.wav`,
    format: "wav",
  }));
}

/**
 * Seed library. Some songs are already separated ("ready" -> fast path) and some
 * are in the catalog but not yet separated (hasStems=false -> selecting them
 * triggers separation). IDs are stable so deep links work.
 */
export function seedSongs(): Song[] {
  const ready = (songId: string, title: string, artist: string): Song => ({
    songId,
    status: "ready",
    title,
    artist,
    durationSec: SAMPLE_DURATION_SEC,
    originalUrl: ORIGINAL_MIX_URL,
    stems: readyStems(),
  });

  const unseparated = (songId: string, title: string, artist: string): Song => ({
    songId,
    status: "queued",
    title,
    artist,
    durationSec: SAMPLE_DURATION_SEC,
    originalUrl: ORIGINAL_MIX_URL,
    stems: [],
  });

  return [
    ready("neon-skyline", "Neon Skyline", "Midnight Atlas"),
    ready("paper-planes", "Paper Planes", "The Hollow Coast"),
    ready("gravity", "Gravity", "Sara Lume"),
    ready("afterglow", "Afterglow", "Kite & Compass"),
    unseparated("echoes-in-static", "Echoes in Static", "Volt Theory"),
    unseparated("riverbend", "Riverbend", "Cosmo & The Tides"),
    unseparated("slow-burn", "Slow Burn", "Marigold"),
    unseparated("low-tide", "Low Tide", "Hours & Oceans"),
  ];
}
