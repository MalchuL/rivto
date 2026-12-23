/** Upload feedback owned by the demo, shared by the panels of one editor. */
import { createRef, useImperativeHandle, useState, type Ref } from "react";
import { AlertCircle, Upload, X } from "lucide-react";
import type { BinaryProvider, FileExtensionOptions } from "@chulane/rivto-react";

type UploadCallbacks = Required<Pick<FileExtensionOptions, "onError" | "onUploadProgress">>;

/**
 * Connects both attachment extensions to a single notification area in the demo.
 *
 * The callbacks can outlive the mounted UI while an editor shuts down. React
 * clears the ref on unmount so late callbacks cannot update a replacement editor.
 *
 * @param provider - Storage used by the demo for files and images.
 * @returns Extension options and the notification area to render once beside the editor.
 */
export function createDemoUploads(provider: BinaryProvider) {
  const ref = createRef<UploadCallbacks>();
  const options: FileExtensionOptions = {
    provider,
    onError: (error) => ref.current?.onError(error),
    onUploadProgress: (file, progress) => ref.current?.onUploadProgress(file, progress),
  };
  return { options, notifications: <UploadNotifications ref={ref} /> };
}

/**
 * Summarizes concurrent writes without listing every filename over the editor controls.
 *
 * @param uploads - Active writes and their latest reported completion fractions.
 * @returns A file count for multiple writes or a filename with progress for a single write.
 */
function formatUploadProgress(uploads: ReadonlyMap<File, number>): string {
  if (uploads.size !== 1) {
    return `Uploading ${uploads.size} files…`;
  }
  const [file, progress] = uploads.entries().next().value!;
  const name = file.name || "file";
  return progress ? `Uploading ${name} ${Math.round(progress * 100)}%` : `Uploading ${name}…`;
}

/**
 * Displays concurrent writes and the most recent failure outside the editable surface.
 *
 * @param props - Demo notification bindings.
 * @param props.ref - Receives callbacks while the host UI is mounted.
 * @returns Pending transfers and a dismissible error, or nothing while idle.
 */
function UploadNotifications({ ref }: { ref: Ref<UploadCallbacks> }) {
  const [uploads, setUploads] = useState(() => new Map<File, number>());
  const [error, setError] = useState<string>();
  useImperativeHandle(
    ref,
    () => ({
      onError: (reason) => setError(reason instanceof Error ? reason.message : String(reason)),
      onUploadProgress: (file, progress) =>
        setUploads((current) => {
          const next = new Map(current);
          if (progress === null) {
            next.delete(file);
          } else {
            next.set(file, progress);
          }
          return next;
        }),
    }),
    [],
  );
  if (!uploads.size && !error) {
    return null;
  }
  return (
    <div className="demo-upload-notifications">
      {uploads.size > 0 && (
        <div role="status">
          <Upload size={16} aria-hidden />
          <span>{formatUploadProgress(uploads)}</span>
        </div>
      )}
      {error && (
        <div role="alert">
          <AlertCircle size={16} aria-hidden />
          <span>{error}</span>
          <button
            type="button"
            aria-label="Dismiss upload error"
            onClick={() => setError(undefined)}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
