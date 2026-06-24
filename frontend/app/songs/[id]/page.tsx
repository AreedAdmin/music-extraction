"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getApiClient } from "@/lib/api";
import { useSong } from "@/lib/hooks/useSong";
import { useJobProgress } from "@/lib/hooks/useJobProgress";
import { Card } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import { AlertIcon, ArrowLeftIcon } from "@/components/ui/Icons";
import { ProcessingView } from "@/components/processing/ProcessingView";
import { PreSplitView } from "@/components/song/PreSplitView";
import { StemPlayer } from "@/components/player/StemPlayer";

/**
 * The song page handles three states for a track that isn't ready yet:
 *   - PRE-SPLIT: preview the original; separation starts ONLY when the user
 *     presses "Split This" (we never auto-trigger it).
 *   - PROCESSING: a job is running (just started, or re-attached after the user
 *     returned to an in-flight song).
 *   - READY: swap in the multitrack player.
 */
export default function SongPage() {
  const { id } = useParams<{ id: string }>();
  const { song, loading, error, refetch } = useSong(id);

  // The separation job we're tracking. Null until we (re)start one.
  const [jobId, setJobId] = useState<string | null>(null);
  // Guards the separate() call so we never fire two in flight at once (e.g. a
  // re-render between "queued" and the job id landing, or a double Retry click).
  const separatingRef = useRef(false);

  // Kick off (or re-attach to) separation for this song. separate() is
  // idempotent on the backend: it returns the running job if one exists, a
  // ready/dedup result if stems already exist, or starts a fresh job.
  const startSeparation = useCallback(() => {
    if (separatingRef.current) return;
    separatingRef.current = true;
    getApiClient()
      .separate(id)
      .then((res) => {
        // Already done (dedup / fast path): just reload the now-ready song.
        if (res.deduped || res.status === "ready") {
          return refetch();
        }
        setJobId(res.jobId);
      })
      .catch(() => {
        // Swallow: a load error surfaces via useSong; a transient separate()
        // failure leaves us on the processing screen, where Retry is available.
      })
      .finally(() => {
        separatingRef.current = false;
      });
  }, [id, refetch]);

  // Re-attach to an ALREADY-running job when returning to a song that's mid-
  // separation (e.g. navigated away and back). This does not start a new run —
  // separate() is idempotent and returns the in-flight job. We deliberately do
  // NOT auto-start for "queued"/"failed" songs: that requires "Split This".
  useEffect(() => {
    if (song?.status === "processing" && !jobId) {
      startSeparation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.status]);

  const { progress, status, isFailed } = useJobProgress(jobId, {
    onDone: () => {
      refetch();
    },
    onFailed: () => {},
  });

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/"
        className="inline-flex w-fit items-center gap-1.5 text-sm text-slate-400 transition-colors hover:text-white"
      >
        <ArrowLeftIcon size={16} />
        Back
      </Link>

      {loading ? (
        <div className="flex justify-center py-24">
          <Spinner size={28} />
        </div>
      ) : error ? (
        <LoadError message={error} />
      ) : !song ? (
        <LoadError message="Song not found." />
      ) : song.status === "ready" ? (
        <StemPlayer song={song} />
      ) : jobId || song.status === "processing" ? (
        <ProcessingView
          song={song}
          progress={progress}
          status={status}
          failed={isFailed}
          // Retry just starts a fresh job; the mock replaces the failed one.
          onRetry={startSeparation}
        />
      ) : (
        // Not split yet: preview + explicit "Split This" (no auto-trigger).
        <PreSplitView song={song} onSplit={startSeparation} />
      )}
    </div>
  );
}

function LoadError({ message }: { message: string }) {
  return (
    <Card className="animate-fade-in mx-auto flex w-full max-w-md flex-col items-center gap-4 px-6 py-10 text-center">
      <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        <AlertIcon size={18} className="shrink-0" />
        <span>{message}</span>
      </div>
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm text-slate-300 transition-colors hover:text-white"
      >
        <ArrowLeftIcon size={16} />
        Back to browse
      </Link>
    </Card>
  );
}
