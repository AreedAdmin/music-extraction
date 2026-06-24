"use client";

import { useCallback, useSyncExternalStore } from "react";
import { previewPlayer } from "@/lib/audio/previewPlayer";

/**
 * Subscribes a component to the shared preview player for one track.
 * `isPlaying` reflects whether THIS track is the one currently playing.
 */
export function usePreviewPlayer(id: string, url: string | null) {
  const isPlaying = useSyncExternalStore(
    previewPlayer.subscribe,
    () => previewPlayer.isPlaying(id),
    () => false, // server snapshot — nothing plays during SSR
  );

  const toggle = useCallback(() => {
    if (url) void previewPlayer.toggle(id, url);
  }, [id, url]);

  return { isPlaying, toggle, disabled: !url };
}
