"use client";

import Link from "next/link";
import { useState } from "react";
import { Hero } from "@/components/home/Hero";
import { SongGrid } from "@/components/home/SongGrid";
import { Card } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import { Cover } from "@/components/ui/Cover";
import { AlertIcon, UploadIcon } from "@/components/ui/Icons";
import { buttonVariants } from "@/components/ui/Button";
import { useSearch } from "@/lib/hooks/useSearch";
import { useRecentSongs } from "@/lib/hooks/useRecentSongs";
import type { SearchResult } from "@/lib/types";

export default function HomePage() {
  // The search query is owned here and flows down into the Hero's SearchBar.
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const searching = trimmed.length > 0;

  return (
    <div className="flex flex-col gap-10">
      <Hero query={query} onQueryChange={setQuery} />
      {searching ? (
        <SearchSection query={trimmed} />
      ) : (
        <RecentSection />
      )}
    </div>
  );
}

/** Live, debounced search results for the current query. */
function SearchSection({ query }: { query: string }) {
  const { results, loading, error } = useSearch(query);
  return (
    <ResultsSection
      heading={
        <>
          Results for <span className="text-white">“{query}”</span>
        </>
      }
      results={results}
      loading={loading}
      error={error}
      emptyMessage={`No songs match “${query}”.`}
    />
  );
}

/** Recent / popular songs shown when there is no active search. */
function RecentSection() {
  const { results, loading, error } = useRecentSongs();
  return (
    <ResultsSection
      heading="Recent"
      results={results}
      loading={loading}
      error={error}
      emptyMessage="No songs yet."
    />
  );
}

/**
 * Shared section shell handling the three async states (loading / error /
 * empty) plus the populated grid, so search and recent stay consistent.
 */
function ResultsSection({
  heading,
  results,
  loading,
  error,
  emptyMessage,
}: {
  heading: React.ReactNode;
  results: SearchResult[];
  loading: boolean;
  error: string | null;
  emptyMessage: string;
}) {
  return (
    <section className="animate-fade-in flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-white">{heading}</h2>

      {error ? (
        <ErrorNotice message={error} />
      ) : loading ? (
        <SkeletonGrid />
      ) : results.length === 0 ? (
        <EmptyState message={emptyMessage} />
      ) : (
        <SongGrid results={results} />
      )}
    </section>
  );
}

/** Placeholder cards shown while results load. */
function SkeletonGrid() {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
      aria-hidden
    >
      {Array.from({ length: 6 }).map((_, i) => (
        <Card key={i} className="flex h-full items-center gap-3 p-3">
          <div className="h-14 w-14 shrink-0 animate-pulse rounded-xl bg-surface-overlay" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-4 w-2/3 animate-pulse rounded bg-surface-overlay" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-surface-overlay" />
            <div className="h-4 w-20 animate-pulse rounded-full bg-surface-overlay" />
          </div>
        </Card>
      ))}
    </div>
  );
}

/** Friendly empty state nudging the user to upload. */
function EmptyState({ message }: { message: string }) {
  return (
    <Card className="flex flex-col items-center gap-4 px-6 py-12 text-center">
      <Cover seed={message} size={48} className="opacity-60" />
      <div className="space-y-1">
        <p className="font-medium text-white">{message}</p>
        <p className="text-sm text-slate-400">
          Upload a track and we&apos;ll split it into six stems.
        </p>
      </div>
      <Link href="/upload" className={buttonVariants({ variant: "secondary", size: "md" })}>
        <UploadIcon size={16} />
        Upload a song
      </Link>
    </Card>
  );
}

/** Subtle red notice for a failed request. */
function ErrorNotice({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
    >
      <AlertIcon size={18} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
