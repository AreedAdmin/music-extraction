import { cn } from "@/lib/cn";

export interface ProgressBarProps {
  /** 0..1. Ignored when `indeterminate`. */
  value?: number;
  indeterminate?: boolean;
  className?: string;
  color?: string; // defaults to brand
}

export function ProgressBar({ value = 0, indeterminate, className, color }: ProgressBarProps) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-surface-overlay", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : pct}
    >
      {indeterminate ? (
        <div className="absolute inset-y-0 left-0 w-1/3 animate-shimmer rounded-full bg-brand" />
      ) : (
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%`, backgroundColor: color ?? "#7c5cff" }}
        />
      )}
    </div>
  );
}
