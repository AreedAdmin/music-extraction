"use client";

import { useEffect, useState } from "react";
import { getApiClient } from "@/lib/api";
import type { SearchResult } from "@/lib/types";

/** Recent / popular songs for the home screen. */
export function useRecentSongs(limit = 8) {
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getApiClient()
      .getRecent(limit)
      .then((r) => active && setResults(r))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [limit]);

  return { results, loading, error };
}
