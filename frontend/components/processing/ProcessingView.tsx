"use client";

import { STEM_ORDER } from "@/lib/stems";
import { formatPercent } from "@/lib/format";
import type { Song } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { Cover } from "@/components/ui/Cover";
import { Button } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { StemBadge } from "@/components/ui/StemBadge";
import { AlertIcon } from "@/components/ui/Icons";

export interface ProcessingViewProps {
  song: Song;
  /** 0..1 progress from the job stream. */
  progress: number;
  /** Job status string ("queued" | "processing" | ...). */
  status: string;
  failed?: boolean;
  onRetry: () => void;
}

/**
 * The "slow path" screen — calm, honest progress while htdemucs_6s extracts the
 * six stems. Transitions straight into the player once the song is ready (the
 * page swaps this out for <StemPlayer> on status === "ready").
 */
export function ProcessingView({
  song,
  progress,
  status,
  failed,
  onRetry,
}: ProcessingViewProps) {
  const isQueued = status === "queued";

  return (
    <Card className="animate-fade-in mx-auto flex w-full max-w-xl flex-col items-center gap-6 px-6 py-10 text-center">
      {/* Song identity */}
      <div className="flex flex-col items-center gap-3">
        <Cover seed={song.songId} size={72} />
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-white">
            {song.title ?? "Untitled track"}
          </h1>
          <p className="text-sm text-slate-400">{song.artist ?? "Unknown artist"}</p>
        </div>
      </div>

      {failed ? (
        <FailedState onRetry={onRetry} />
      ) : (
        <ProgressState progress={progress} isQueued={isQueued} />
      )}

      {/* The six stems being extracted. Dimmed + pulsing while we work; the
          failed state shows them at rest. */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {STEM_ORDER.map((type) => (
          <StemBadge
            key={type}
            type={type}
            className={failed ? "opacity-40" : "animate-pulse opacity-60"}
          />
        ))}
      </div>
    </Card>
  );
}

function ProgressState({ progress, isQueued }: { progress: number; isQueued: boolean }) {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <ProgressBar
        value={progress}
        indeterminate={isQueued}
        aria-label="Separation progress"
      />
      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-300">
          {isQueued ? "Queued…" : "Separating with htdemucs_6s…"}
        </span>
        {!isQueued && (
          <span className="font-mono tabular-nums text-slate-400">
            {formatPercent(progress)}
          </span>
        )}
      </div>
      <p className="text-xs text-slate-500">This usually takes a moment.</p>
    </div>
  );
}

function FailedState({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex w-full max-w-md flex-col items-center gap-4"
    >
      <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        <AlertIcon size={18} className="shrink-0" />
        <span>Separation failed. Please try again.</span>
      </div>
      <Button variant="primary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
