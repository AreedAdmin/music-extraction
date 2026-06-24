"use client";

import { formatDuration } from "@/lib/format";
import { IconButton } from "@/components/ui/IconButton";
import { Slider } from "@/components/ui/Slider";
import { PlayIcon, PauseIcon, VolumeIcon } from "@/components/ui/Icons";

export interface TransportBarProps {
  isPlaying: boolean;
  /** Current playhead position (seconds). */
  currentTime: number;
  /** Total duration (seconds). */
  duration: number;
  /** Whether the player has decoded and is safe to control. */
  ready: boolean;
  onTogglePlay: () => void;
  /** Seek to a fraction (0..1) of the duration. */
  onSeekFraction: (fraction: number) => void;
  masterVolume: number;
  onMasterVolume: (v: number) => void;
}

/** Master transport: one play/pause + seek + volume controlling all stems. */
export function TransportBar({
  isPlaying,
  currentTime,
  duration,
  ready,
  onTogglePlay,
  onSeekFraction,
  masterVolume,
  onMasterVolume,
}: TransportBarProps) {
  const seekValue = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-surface-border bg-surface-overlay/60 p-3 sm:flex-row sm:items-center sm:gap-4">
      <IconButton
        label={isPlaying ? "Pause" : "Play"}
        active={isPlaying}
        activeColor="#7c5cff"
        onClick={onTogglePlay}
        disabled={!ready}
        className="h-11 w-11 shrink-0"
      >
        {isPlaying ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
      </IconButton>

      {/* Time + seek */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums text-slate-300">
          {formatDuration(currentTime)}
        </span>
        <div className="min-w-0 flex-1">
          <Slider
            value={seekValue}
            onChange={onSeekFraction}
            label="Seek"
            disabled={!ready}
          />
        </div>
        <span className="w-12 shrink-0 font-mono text-xs tabular-nums text-slate-400">
          {formatDuration(duration)}
        </span>
      </div>

      {/* Master volume */}
      <div className="flex shrink-0 items-center gap-2 sm:w-40">
        <VolumeIcon size={18} className="shrink-0 text-slate-400" />
        <div className="w-full min-w-[6rem]">
          <Slider
            value={masterVolume}
            onChange={onMasterVolume}
            label="Master volume"
            disabled={!ready}
          />
        </div>
      </div>
    </div>
  );
}
