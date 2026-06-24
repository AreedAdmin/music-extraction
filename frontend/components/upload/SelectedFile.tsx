"use client";

import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format";
import { FileAudioIcon, XIcon } from "@/components/ui/Icons";

export interface SelectedFileProps {
  file: File;
  onRemove: () => void;
  disabled?: boolean;
}

/** A compact row showing the chosen file with a remove control. */
export function SelectedFile({ file, onRemove, disabled }: SelectedFileProps) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-surface-border bg-surface-overlay px-4 py-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-subtle text-brand">
        <FileAudioIcon size={20} />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-white" title={file.name}>
          {file.name}
        </p>
        <p className="text-sm text-slate-400">{formatBytes(file.size)}</p>
      </div>

      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label="Remove file"
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors",
          "hover:bg-surface-border hover:text-white",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/70",
          "disabled:opacity-50 disabled:pointer-events-none",
        )}
      >
        <XIcon size={18} />
      </button>
    </div>
  );
}
