import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Highlights the button as the "on" state (e.g. active mute/solo). */
  active?: boolean;
  /** Accent color for the active state (e.g. a stem color). */
  activeColor?: string;
  size?: "sm" | "md";
  label: string; // required for a11y (aria-label)
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ active, activeColor, size = "md", label, className, style, children, ...props }, ref) => (
    <button
      ref={ref}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        "inline-flex items-center justify-center rounded-lg border transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/70",
        size === "sm" ? "h-8 w-8" : "h-10 w-10",
        active
          ? "border-transparent text-white"
          : "border-surface-border bg-surface-overlay text-slate-300 hover:text-white hover:bg-surface-border",
        className,
      )}
      style={active && activeColor ? { backgroundColor: activeColor, ...style } : style}
      {...props}
    >
      {children}
    </button>
  ),
);
IconButton.displayName = "IconButton";
