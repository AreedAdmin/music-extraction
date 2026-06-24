"use client";

import type { MouseEvent } from "react";
import { cn } from "@/lib/cn";
import { usePreviewPlayer } from "@/lib/hooks/usePreviewPlayer";
import { PlayIcon, PauseIcon } from "@/components/ui/Icons";

export interface PreviewButtonProps {
  /** Stable id for the track (e.g. songId) — used to coordinate "only one plays". */
  id: string;
  /** Original-track URL. When null, the button is disabled. */
  url: string | null;
  /** Track title, for the accessible label. */
  title: string;
  size?: number;
  className?: string;
  /**
   * When true, stops the click from bubbling/navigating — needed when the button
   * sits on top of a clickable card (the home SongCard).
   */
  stopPropagation?: boolean;
}

/** Round play/pause button that previews a song's original (un-stemmed) audio. */
export function PreviewButton({
  id,
  url,
  title,
  size = 40,
  className,
  stopPropagation,
}: PreviewButtonProps) {
  const { isPlaying, toggle, disabled } = usePreviewPlayer(id, url);

  function handleClick(e: MouseEvent) {
    if (stopPropagation) {
      e.preventDefault();
      e.stopPropagation();
    }
    toggle();
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      aria-pressed={isPlaying}
      aria-label={`${isPlaying ? "Pause" : "Play"} ${title}${disabled ? " (preview unavailable)" : ""}`}
      title={disabled ? "Preview unavailable" : isPlaying ? "Pause" : "Play original"}
      className={cn(
        "inline-flex items-center justify-center rounded-full text-white shadow-glow ring-1 ring-black/20 transition",
        "bg-brand hover:bg-brand-hover hover:scale-105 active:scale-95",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80",
        "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {isPlaying ? (
        <PauseIcon size={Math.round(size * 0.5)} />
      ) : (
        // Nudge the play triangle visually centered.
        <PlayIcon size={Math.round(size * 0.5)} className="translate-x-[1px]" />
      )}
    </button>
  );
}
