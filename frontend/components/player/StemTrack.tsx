"use client";

import { cn } from "@/lib/cn";
import { STEM_META } from "@/lib/stems";
import type { Stem, StemType } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { IconButton } from "@/components/ui/IconButton";
import { Slider } from "@/components/ui/Slider";
import {
  DownloadIcon,
  HeadphonesIcon,
  VolumeIcon,
  VolumeMuteIcon,
} from "@/components/ui/Icons";

export interface StemTrackProps {
  type: StemType;
  /** The stem's data (for the download URL). May be undefined if the song is
   *  missing this stem; we still render the row but disable playback controls. */
  stem?: Stem;
  /** Ref-callback from the player hook — mounts the waveform into our container. */
  containerRef: (el: HTMLDivElement | null) => void;
  volume: number;
  muted: boolean;
  soloed: boolean;
  /** True once the player's leader instance has decoded. */
  ready: boolean;
  onVolume: (v: number) => void;
  onToggleMute: () => void;
  onToggleSolo: () => void;
}

export function StemTrack({
  type,
  stem,
  containerRef,
  volume,
  muted,
  soloed,
  ready,
  onVolume,
  onToggleMute,
  onToggleSolo,
}: StemTrackProps) {
  const meta = STEM_META[type];
  const color = meta.color;
  const downloadHref = stem?.downloadUrl ?? stem?.url ?? null;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-surface-border bg-surface/40 p-3 sm:flex-row sm:items-center sm:gap-4">
      {/* Stem label + experimental flag */}
      <div className="flex w-28 shrink-0 items-center gap-2">
        <span className="inline-flex items-center gap-2 text-sm font-medium" style={{ color }}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
          {meta.label}
        </span>
        {meta.experimental && (
          <Badge tone="experimental" className="px-1.5 py-0 text-[10px]">
            experimental
          </Badge>
        )}
      </div>

      {/* Waveform — the hook renders the canvas into this container. */}
      <div className="relative min-w-0 flex-1">
        <div
          ref={containerRef}
          className="h-14 w-full overflow-hidden rounded-lg bg-surface-overlay"
          aria-hidden
        />
        {/* Loading shimmer until the audio is decoded. */}
        {!ready && (
          <div className="absolute inset-0 flex items-center overflow-hidden rounded-lg bg-surface-overlay">
            <div className="h-full w-1/3 animate-shimmer rounded-lg bg-gradient-to-r from-transparent via-white/10 to-transparent" />
          </div>
        )}
      </div>

      {/* Controls: mute, solo, volume, download */}
      <div className="flex shrink-0 items-center gap-2">
        <IconButton
          size="sm"
          label={muted ? `Unmute ${meta.label}` : `Mute ${meta.label}`}
          active={muted}
          onClick={onToggleMute}
          disabled={!ready}
        >
          {muted ? <VolumeMuteIcon size={16} /> : <VolumeIcon size={16} />}
        </IconButton>

        <IconButton
          size="sm"
          label={soloed ? `Unsolo ${meta.label}` : `Solo ${meta.label}`}
          active={soloed}
          activeColor={color}
          onClick={onToggleSolo}
          disabled={!ready}
        >
          <HeadphonesIcon size={16} />
        </IconButton>

        <div className="w-24 sm:w-28">
          <Slider
            value={volume}
            onChange={onVolume}
            color={color}
            label={`${meta.label} volume`}
            disabled={!ready}
          />
        </div>

        {downloadHref ? (
          <a
            href={downloadHref}
            download
            aria-label={`Download ${meta.label} stem`}
            title={`Download ${meta.label} stem`}
            className={cn(
              "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-surface-border bg-surface-overlay text-slate-300 transition-colors",
              "hover:bg-surface-border hover:text-white",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/70",
            )}
          >
            <DownloadIcon size={16} />
          </a>
        ) : (
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-surface-border bg-surface-overlay text-slate-600">
            <DownloadIcon size={16} />
          </span>
        )}
      </div>
    </div>
  );
}
