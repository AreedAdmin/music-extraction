"use client";

import { useState } from "react";
import { getApiClient } from "@/lib/api";
import type { UploadAccepted } from "@/lib/types";

/** Wraps POST /songs with uploading/error state. */
export function useUpload() {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File, meta?: { title?: string; artist?: string }): Promise<UploadAccepted | null> {
    setUploading(true);
    setError(null);
    try {
      return await getApiClient().uploadSong(file, meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
      return null;
    } finally {
      setUploading(false);
    }
  }

  return { upload, uploading, error };
}
