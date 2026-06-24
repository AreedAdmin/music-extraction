"use client";

import { useCallback, useEffect, useState } from "react";
import { getApiClient } from "@/lib/api";
import type { Song } from "@/lib/types";

/** Loads a single song and exposes a refetch (used when a job completes). */
export function useSong(songId: string | null) {
  const [song, setSong] = useState<Song | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!songId) return;
    try {
      const s = await getApiClient().getSong(songId);
      setSong(s);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load song");
    } finally {
      setLoading(false);
    }
  }, [songId]);

  useEffect(() => {
    setLoading(true);
    refetch();
  }, [refetch]);

  return { song, loading, error, refetch, setSong };
}
