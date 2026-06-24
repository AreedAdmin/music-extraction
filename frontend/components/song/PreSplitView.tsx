"use client";

import { STEM_ORDER } from "@/lib/stems";
import { formatDuration } from "@/lib/format";
import type { Song } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { Cover } from "@/components/ui/Cover";
import { Button } from "@/components/ui/Button";
import { StemBadge } from "@/components/ui/StemBadge";
import { PreviewButton } from "@/components/ui/PreviewButton";
import { SparklesIcon } from "@/components/ui/Icons";

export interface PreSplitViewProps {
  song: Song;
  /** Invoked when the user explicitly asks to separate the track. */
  onSplit: () => void;
}

/**
 * Shown for a song that exists but hasn't been split yet. Lets the user preview
 * the original track, then start separation ONLY by pressing "Split This" —
 * separation is never triggered automatically.
 */
export function PreSplitView({ song, onSplit }: PreSplitViewProps) {
  const title = song.title ?? "Untitled track";

  return (
    <Card className="animate-fade-in mx-auto flex w-full max-w-xl flex-col items-center gap-6 px-6 py-10 text-center">
      {/* Original-track preview */}
      <div className="relative">
        <Cover seed={song.songId} size={104} rounded="rounded-2xl" />
        <div className="pointer-events-none absolute inset-0 rounded-2xl bg-black/25" />
        <PreviewButton
          id={song.songId}
          url={song.originalUrl}
          title={title}
          size={52}
          className="absolute inset-0 m-auto"
        />
      </div>

      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-white">{title}</h1>
        <p className="text-sm text-slate-400">
          {song.artist ?? "Unknown artist"}
          {song.durationSec ? ` · ${formatDuration(song.durationSec)}` : ""}
        </p>
      </div>

      <p className="max-w-sm text-sm text-slate-400">
        Have a listen first. When you&rsquo;re ready, split it into six stems with
        htdemucs_6s.
      </p>

      {/* What you'll get */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {STEM_ORDER.map((type) => (
          <StemBadge key={type} type={type} className="opacity-70" />
        ))}
      </div>

      <Button variant="primary" size="lg" onClick={onSplit}>
        <SparklesIcon size={18} />
        Split This
      </Button>
    </Card>
  );
}
