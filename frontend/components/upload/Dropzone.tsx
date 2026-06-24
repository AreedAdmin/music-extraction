"use client";

import { useRef, useState, type DragEvent } from "react";
import { cn } from "@/lib/cn";
import { UploadIcon } from "@/components/ui/Icons";

/** Audio MIME / extension hints for the file picker (validation lives in the page). */
const ACCEPT = "audio/*,.mp3,.wav,.flac,.m4a,.ogg";

export interface DropzoneProps {
  onFileSelected: (file: File) => void;
  disabled?: boolean;
}

/**
 * Large dashed drop area that supports both drag-and-drop and click-to-browse.
 * It only *picks* a file — format/size validation is the page's responsibility.
 */
export function Dropzone({ onFileSelected, disabled }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function openPicker() {
    if (!disabled) inputRef.current?.click();
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    if (disabled) return;
    e.preventDefault(); // allow drop
    setDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  }

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-label="Upload a song"
      onClick={openPicker}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openPicker();
        }
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/70 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised",
        dragging
          ? "border-brand bg-brand-subtle/60"
          : "border-surface-border bg-surface-overlay/40 hover:border-brand/60 hover:bg-surface-overlay",
        disabled && "cursor-not-allowed opacity-50",
        !disabled && "cursor-pointer",
      )}
    >
      <span
        className={cn(
          "flex h-12 w-12 items-center justify-center rounded-xl text-white transition-colors",
          dragging ? "bg-brand" : "bg-surface-overlay text-brand",
        )}
      >
        <UploadIcon size={24} />
      </span>
      <div className="space-y-1">
        <p className="font-medium text-white">
          {dragging ? "Drop to upload" : "Drag & drop a song here"}
        </p>
        <p className="text-sm text-slate-400">
          or <span className="text-brand">click to browse</span>
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFileSelected(file);
          // Reset so re-selecting the same file fires onChange again.
          e.target.value = "";
        }}
      />
    </div>
  );
}
