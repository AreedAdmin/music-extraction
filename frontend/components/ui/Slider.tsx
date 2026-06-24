"use client";

import { cn } from "@/lib/cn";

export interface SliderProps {
  /** 0..1 */
  value: number;
  onChange: (value: number) => void;
  color?: string;
  className?: string;
  label: string; // a11y
  disabled?: boolean;
}

/**
 * A thin styled range input (0..1). Uses `accentColor` so the native thumb/track
 * pick up the stem color with zero custom CSS plumbing.
 */
export function Slider({ value, onChange, color = "#7c5cff", className, label, disabled }: SliderProps) {
  return (
    <input
      type="range"
      min={0}
      max={1}
      step={0.01}
      value={value}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))}
      className={cn(
        "h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface-overlay",
        "disabled:opacity-40 disabled:cursor-not-allowed",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
        className,
      )}
      style={{ accentColor: color }}
    />
  );
}
