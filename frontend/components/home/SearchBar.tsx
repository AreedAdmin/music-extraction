"use client";

import { SearchIcon } from "@/components/ui/Icons";
import { cn } from "@/lib/cn";

/**
 * Purely presentational search input. The query state lives in the home page;
 * this component just renders the field and reports changes upward.
 */
export function SearchBar({
  value,
  onChange,
  placeholder = "Search the library…",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative w-full", className)}>
      {/* Leading icon (decorative — the input itself carries the label). */}
      <SearchIcon
        size={20}
        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
        aria-hidden
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label="Search the library"
        autoComplete="off"
        className={cn(
          "h-12 w-full rounded-xl border border-surface-border bg-surface-raised pl-12 pr-4 text-base text-white",
          "placeholder:text-slate-500 transition-colors",
          "focus-visible:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/60",
        )}
      />
    </div>
  );
}
