"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Spinner } from "@/components/ui/Spinner";
import { AlertIcon, UploadIcon } from "@/components/ui/Icons";
import { Dropzone } from "@/components/upload/Dropzone";
import { SelectedFile } from "@/components/upload/SelectedFile";
import { useUpload } from "@/lib/hooks/useUpload";
import { formatBytes } from "@/lib/format";

const MAX_BYTES = 50 * 1024 * 1024; // 50 MB
const ALLOWED_EXTENSIONS = [".mp3", ".wav", ".flac", ".m4a", ".ogg"];

/**
 * Client-side validation for a picked file. Returns an error message string
 * when invalid, or `null` when the file is acceptable. Validation deliberately
 * lives here (not in the Dropzone) so the page owns the rules + messaging.
 */
function validateFile(file: File): string | null {
  const isAudioMime = file.type.startsWith("audio/");
  const hasAudioExt = ALLOWED_EXTENSIONS.some((ext) =>
    file.name.toLowerCase().endsWith(ext),
  );
  if (!isAudioMime && !hasAudioExt) {
    return "That doesn't look like an audio file. Use MP3, WAV, FLAC, M4A or OGG.";
  }
  if (file.size > MAX_BYTES) {
    return `That file is ${formatBytes(file.size)} — the limit is 50 MB.`;
  }
  return null;
}

export default function UploadPage() {
  const router = useRouter();
  const { upload, uploading, error: uploadError } = useUpload();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [deduped, setDeduped] = useState(false);

  // Surface either a client-side validation error or the hook's upload error.
  const errorMessage = validationError ?? uploadError;

  function handleFileSelected(file: File) {
    const invalid = validateFile(file);
    if (invalid) {
      setValidationError(invalid);
      setSelectedFile(null); // don't keep an invalid file
      return;
    }
    setValidationError(null);
    setSelectedFile(file);
  }

  function handleRemove() {
    setSelectedFile(null);
    setValidationError(null);
  }

  async function handleUpload() {
    if (!selectedFile) return;
    // Developer note: in the mock, a file whose name contains "fail" simulates a
    // failed separation job (when you later press "Split This" on the song page).
    const result = await upload(selectedFile);
    if (!result) return; // hook exposed an error via `uploadError`

    if (result.deduped) {
      // Identical track already exists — no job ran. Show a brief notice, then go.
      setDeduped(true);
    }
    router.push("/songs/" + result.songId);
  }

  return (
    <div className="mx-auto max-w-2xl animate-fade-in">
      <header className="mb-6 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          Upload a track
        </h1>
        <p className="mt-2 text-slate-400">
          Upload a track, preview it, then split it into 6 stems with htdemucs_6s.
        </p>
      </header>

      <Card className="space-y-4 p-6">
        {selectedFile ? (
          <SelectedFile
            file={selectedFile}
            onRemove={handleRemove}
            disabled={uploading}
          />
        ) : (
          <Dropzone onFileSelected={handleFileSelected} disabled={uploading} />
        )}

        {/* Helper + experimental note under the dropzone. */}
        <div className="space-y-1 text-center text-xs text-slate-500">
          <p>Supported: MP3, WAV, FLAC, M4A, OGG &middot; up to 50 MB</p>
          <p>Guitar &amp; piano stems are experimental — quality varies.</p>
        </div>

        {/* Inline validation / upload error. */}
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-300"
          >
            <AlertIcon size={18} className="mt-0.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Dedup notice while we transition to the existing stems. */}
        {deduped && (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5 text-sm">
            <Badge tone="ready">Already in your library</Badge>
            <span className="text-slate-300">opening stems…</span>
          </div>
        )}

        {/* Primary action — only meaningful once a valid file is chosen. */}
        {selectedFile && (
          <Button
            onClick={handleUpload}
            disabled={uploading}
            size="lg"
            className="w-full"
          >
            {uploading ? (
              <>
                <Spinner size={18} className="text-white" />
                Uploading…
              </>
            ) : (
              <>
                <UploadIcon size={18} />
                Upload track
              </>
            )}
          </Button>
        )}
      </Card>
    </div>
  );
}
