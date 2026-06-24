"use client";

import { useMemo } from "react";
import { STEM_ORDER } from "@/lib/stems";
import { formatDuration } from "@/lib/format";
import type { Song, Stem, StemType } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { Cover } from "@/components/ui/Cover";
import { SparklesIcon } from "@/components/ui/Icons";
import { useMultitrackPlayer } from "@/lib/hooks/useMultitrackPlayer";
import { TransportBar } from "@/components/player/TransportBar";
import { StemTrack } from "@/components/player/StemTrack";

/** The payoff screen: synchronized multitrack playback of the six stems. */
export function StemPlayer({ song }: { song: Song }) {
  const player = useMultitrackPlayer(song.stems);

  // Quick lookup so we can render in canonical STEM_ORDER while pulling each
  // stem's url/downloadUrl from the song's (unordered) stem array.
  const stemByType = useMemo(() => {
    const map = {} as Partial<Record<StemType, Stem>>;
    for (const s of song.stems) map[s.type] = s;
    return map;
  }, [song.stems]);

  return (
    <Card className="animate-fade-in flex flex-col gap-5 p-5 sm:p-6">
      {/* Header: cover + title/artist + duration */}
      <div className="flex items-center gap-4">
        <Cover seed={song.songId} size={72} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold text-white">
            {song.title ?? "Untitled track"}
          </h1>
          <p className="truncate text-sm text-slate-400">
            {song.artist ?? "Unknown artist"}
          </p>
        </div>
        <span className="shrink-0 font-mono text-sm tabular-nums text-slate-400">
          {formatDuration(player.duration || song.durationSec)}
        </span>
      </div>

      {/* Master transport */}
      <TransportBar
        isPlaying={player.isPlaying}
        currentTime={player.currentTime}
        duration={player.duration}
        ready={player.ready}
        onTogglePlay={player.togglePlay}
        onSeekFraction={player.seekFraction}
        masterVolume={player.masterVolume}
        onMasterVolume={player.setMasterVolume}
      />

      {/* Per-stem tracks, in canonical order */}
      <div className="flex flex-col gap-2">
        {STEM_ORDER.map((type) => (
          <StemTrack
            key={type}
            type={type}
            stem={stemByType[type]}
            containerRef={player.registerContainer(type)}
            volume={player.volumes[type]}
            muted={player.muted[type]}
            soloed={player.solo === type}
            ready={player.ready}
            onVolume={(v) => player.setVolume(type, v)}
            onToggleMute={() => player.toggleMute(type)}
            onToggleSolo={() => player.toggleSolo(type)}
          />
        ))}
      </div>

      {/* Footer notes */}
      <div className="flex flex-col gap-1 border-t border-surface-border pt-4 text-xs text-slate-500">
        <p className="flex items-center gap-1.5">
          <SparklesIcon size={14} className="text-brand" />
          Guitar &amp; piano are experimental — quality varies.
        </p>
        <p>Download any stem with the download button on its track.</p>
      </div>
    </Card>
  );
}
