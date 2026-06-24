import Link from "next/link";
import { SearchBar } from "@/components/home/SearchBar";
import { StemBadge } from "@/components/ui/StemBadge";
import { buttonVariants } from "@/components/ui/Button";
import { UploadIcon, SparklesIcon } from "@/components/ui/Icons";
import { STEM_ORDER } from "@/lib/stems";

/**
 * Top of the home screen: headline, subcopy, the search field + upload CTA, and
 * a subtle row of the six stems StemMe produces. The search query is owned by
 * the page, so this is a thin wrapper around `SearchBar`.
 */
export function Hero({
  query,
  onQueryChange,
}: {
  query: string;
  onQueryChange: (value: string) => void;
}) {
  return (
    <section className="animate-fade-in flex flex-col items-center gap-6 py-8 text-center sm:py-12">
      {/* Eyebrow */}
      <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand-subtle px-3 py-1 text-xs font-medium text-violet-300">
        <SparklesIcon size={14} />
        Powered by htdemucs_6s
      </span>

      <div className="max-w-2xl space-y-3">
        <h1 className="text-balance text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Split any song into six stems
        </h1>
        <p className="text-balance text-base text-slate-400 sm:text-lg">
          Search the library or upload a track, then play vocals, drums, bass,
          guitar, piano and other — each on its own.
        </p>
      </div>

      {/* Search + upload CTA */}
      <div className="flex w-full max-w-2xl flex-col gap-3 sm:flex-row">
        <SearchBar value={query} onChange={onQueryChange} className="flex-1" />
        <Link
          href="/upload"
          className={buttonVariants({ variant: "primary", size: "lg", className: "shrink-0" })}
        >
          <UploadIcon size={18} />
          Upload a song
        </Link>
      </div>

      {/* The six stems, surfaced subtly. */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {STEM_ORDER.map((type) => (
          <StemBadge key={type} type={type} />
        ))}
      </div>
    </section>
  );
}
