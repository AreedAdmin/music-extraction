import { cn } from "@/lib/cn";
import { stemMeta } from "@/lib/stems";
import type { StemType } from "@/lib/types";

/** A small colored chip naming a stem, used in cards and the player. */
export function StemBadge({ type, className }: { type: StemType; className?: string }) {
  const meta = stemMeta(type);
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", className)}
      style={{ backgroundColor: `${meta.color}1f`, color: meta.color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
      {meta.label}
    </span>
  );
}
