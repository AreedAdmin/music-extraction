import { SongCard } from "@/components/home/SongCard";
import type { SearchResult } from "@/lib/types";

/** Responsive grid of song cards. */
export function SongGrid({ results }: { results: SearchResult[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {results.map((result) => (
        <SongCard key={result.songId} result={result} />
      ))}
    </div>
  );
}
