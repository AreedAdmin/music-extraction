import type { StemType } from "@/lib/types";

/**
 * Presentation metadata for each stem: display label, the accent color used in
 * badges/waveforms/track headers, and whether the stem is "experimental".
 *
 * Guitar and piano are flagged experimental because htdemucs_6s separates them
 * least reliably (see docs/02-model-layer.md §5 and docs/08-ui-design.md §3) —
 * the UI surfaces this honestly rather than letting users assume a bug.
 *
 * Colors mirror `theme.extend.colors.stem` in tailwind.config.ts.
 */
export interface StemMeta {
  type: StemType;
  label: string;
  color: string; // hex — usable in inline styles and canvas (wavesurfer)
  experimental: boolean;
  /** Short hint shown in tooltips / under experimental stems. */
  note?: string;
}

export const STEM_META: Record<StemType, StemMeta> = {
  vocals: { type: "vocals", label: "Vocals", color: "#f472b6", experimental: false },
  drums: { type: "drums", label: "Drums", color: "#fb923c", experimental: false },
  bass: { type: "bass", label: "Bass", color: "#a78bfa", experimental: false },
  guitar: {
    type: "guitar",
    label: "Guitar",
    color: "#34d399",
    experimental: true,
    note: "Experimental — separation quality varies.",
  },
  piano: {
    type: "piano",
    label: "Piano",
    color: "#60a5fa",
    experimental: true,
    note: "Experimental — separation quality varies.",
  },
  other: { type: "other", label: "Other", color: "#94a3b8", experimental: false },
};

/** Canonical display order for the 6 stems in the player. */
export const STEM_ORDER: StemType[] = [
  "vocals",
  "drums",
  "bass",
  "guitar",
  "piano",
  "other",
];

export function stemMeta(type: StemType): StemMeta {
  return STEM_META[type];
}
