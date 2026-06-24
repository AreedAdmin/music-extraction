import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Cover } from "@/components/ui/Cover";
import { Badge } from "@/components/ui/Badge";
import { PreviewButton } from "@/components/ui/PreviewButton";
import { CheckIcon } from "@/components/ui/Icons";
import type { SearchResult } from "@/lib/types";

/**
 * A single search/recent result. The cover doubles as a preview play button so
 * you can hear the original track before splitting it; the rest of the card is a
 * "stretched link" to the song's page. The status badge tells you whether
 * opening it is instant (stems ready) or will offer a split (see docs/08 §4).
 *
 * Layering: the stretched <Link> is absolutely positioned at z-0 so it covers
 * the (non-positioned) text and handles whole-card navigation; the cover/preview
 * wrapper is z-10 so the play button sits ABOVE the link and stays clickable.
 */
export function SongCard({ result }: { result: SearchResult }) {
  const { songId, title, artist, hasStems, originalUrl } = result;
  const displayTitle = title ?? "Untitled";

  return (
    <Card className="group relative flex h-full items-center gap-3 p-3 transition-colors hover:border-brand/40 hover:bg-surface-overlay">
      {/* Cover with an overlaid preview play button. */}
      <div className="relative z-10 shrink-0">
        <Cover seed={songId} size={56} />
        {/* Subtle scrim so the button reads against any gradient. */}
        <div className="pointer-events-none absolute inset-0 rounded-xl bg-black/25" />
        <PreviewButton
          id={songId}
          url={originalUrl}
          title={displayTitle}
          size={32}
          stopPropagation
          className="absolute inset-0 m-auto"
        />
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-white">{displayTitle}</p>
        <p className="truncate text-sm text-slate-400">{artist ?? "Unknown artist"}</p>

        <div className="mt-2">
          {hasStems ? (
            <Badge tone="ready">
              <CheckIcon size={12} />
              Stems ready
            </Badge>
          ) : (
            <Badge tone="pending">Will separate</Badge>
          )}
        </div>
      </div>

      {/* Stretched link: navigates from anywhere on the card except the button. */}
      <Link
        href={`/songs/${songId}`}
        aria-label={`Open ${displayTitle}`}
        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/70 focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
      />
    </Card>
  );
}
