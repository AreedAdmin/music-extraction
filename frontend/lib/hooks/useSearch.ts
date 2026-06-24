"use client";

import { useEffect, useRef, useState } from "react";
import { getApiClient } from "@/lib/api";
import type { SearchResult } from "@/lib/types";

/**
 * Debounced library search. Returns results for the current query, with loading
 * and error flags. Stale responses are discarded (last-query-wins).
 */
export function useSearch(query: string, debounceMs = 250) {
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    const handle = setTimeout(async () => {
      try {
        const res = await getApiClient().search(query);
        if (id === reqId.current) setResults(res);
      } catch (e) {
        if (id === reqId.current) setError(errMsg(e));
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, debounceMs);

    return () => clearTimeout(handle);
  }, [query, debounceMs]);

  return { results, loading, error };
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}
