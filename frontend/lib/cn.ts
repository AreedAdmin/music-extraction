import clsx, { type ClassValue } from "clsx";

/** Tiny className combiner used across all UI components. */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
