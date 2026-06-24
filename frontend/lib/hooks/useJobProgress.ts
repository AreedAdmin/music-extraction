"use client";

import { useEffect, useState } from "react";
import { getApiClient } from "@/lib/api";
import type { JobState } from "@/lib/types";

/**
 * Subscribes to a separation job's live progress (SSE in prod, simulated in the
 * mock). Pass `null` to disable. `onDone` fires once when the job reaches
 * "ready" — the song page uses it to refetch the now-ready song.
 */
export function useJobProgress(
  jobId: string | null,
  opts?: { onDone?: () => void; onFailed?: (error?: string) => void },
) {
  const [state, setState] = useState<JobState | null>(null);

  useEffect(() => {
    if (!jobId || jobId === "-") return;
    setState(null);
    let done = false;
    const unsub = getApiClient().subscribeJob(jobId, (s) => {
      setState(s);
      if (done) return;
      if (s.status === "ready") {
        done = true;
        opts?.onDone?.();
      } else if (s.status === "failed") {
        done = true;
        opts?.onFailed?.(s.error ?? undefined);
      }
    });
    return unsub;
    // onDone/onFailed intentionally excluded — callers pass inline closures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  return {
    state,
    progress: state?.progress ?? 0,
    status: state?.status ?? "queued",
    isQueued: state?.status === "queued",
    isProcessing: state?.status === "processing",
    isReady: state?.status === "ready",
    isFailed: state?.status === "failed",
    error: state?.error ?? null,
  };
}
