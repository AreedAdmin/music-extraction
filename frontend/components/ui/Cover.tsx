import { cn } from "@/lib/cn";
import { WaveIcon } from "@/components/ui/Icons";

/**
 * Deterministic gradient "album art" derived from a seed string (song id/title),
 * so the same song always renders the same cover and the three feature areas
 * (home cards, upload preview, player header) stay visually consistent.
 */
export function Cover({
  seed,
  size = 56,
  rounded = "rounded-xl",
  className,
}: {
  seed: string;
  size?: number;
  rounded?: string;
  className?: string;
}) {
  const [a, b] = gradientFor(seed);
  return (
    <div
      className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", rounded, className)}
      style={{ width: size, height: size, backgroundImage: `linear-gradient(135deg, ${a}, ${b})` }}
      aria-hidden
    >
      <WaveIcon size={Math.round(size * 0.4)} className="text-white/80" />
    </div>
  );
}

function gradientFor(seed: string): [string, string] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const h1 = h % 360;
  const h2 = (h1 + 50 + (h % 60)) % 360;
  return [`hsl(${h1} 70% 55%)`, `hsl(${h2} 65% 42%)`];
}
