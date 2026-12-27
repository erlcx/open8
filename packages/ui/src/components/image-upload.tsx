import * as React from "react";
import { Crop, ImageIcon, Upload, X } from "lucide-react";

import { cn, withImageSize } from "../lib/utils";
import { Button } from "./button";
import { ImageCropDialog, type ImageAspect } from "./image-cropper";

export interface ImageUploadProps {
  /** Current image URL, or null when none is set. */
  value: string | null;
  /** Called with the new URL after a successful upload, or null when removed. */
  onChange: (url: string | null) => void;
  /** Uploads the chosen file and resolves to its public URL. */
  upload: (file: File) => Promise<string>;
  disabled?: boolean;
  className?: string;
  /** Tailwind sizing for the preview box (defaults to a square thumbnail). */
  previewClassName?: string;
  /** Accepted mime types. */
  accept?: string;
  /**
   * When set, a chosen file is cropped to this width÷height before uploading, and
   * an existing image can be re-cropped. Omit for images with no fixed frame.
   */
  aspect?: ImageAspect;
  /** Heading for the crop dialog, e.g. "Crop banner". */
  cropTitle?: string;
}

/**
 * Presentational image picker: preview + upload/replace/remove. It is decoupled
 * from any transport — the caller supplies `upload`, which returns the URL.
 */
export function ImageUpload({
  value,
  onChange,
  upload,
  disabled,
  className,
  previewClassName,
  accept = "image/png,image/jpeg,image/webp,image/gif",
  aspect,
  cropTitle
}: ImageUploadProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [cropping, setCropping] = React.useState<File | null>(null);

  async function send(file: File) {
    setBusy(true);
    setError(null);
    try {
      const url = await upload(file);
      onChange(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    // Crop first when the target has a fixed frame — uploading then cropping
    // would leave the uncropped original as the stored image if they cancel.
    if (aspect) {
      setError(null);
      setCropping(file);
      return;
    }
    await send(file);
  }

  /**
   * Re-crop the image already in the field. The stored image is fetched back as a
   * file so the crop dialog has the same input either way; our CDN is
   * same-origin-ish and CORS-enabled, but a fetch can still fail, so this
   * degrades to "pick the file again" rather than throwing.
   */
  async function recrop() {
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(value, { mode: "cors" });
      if (!response.ok) throw new Error(`Fetch failed (${response.status})`);
      const blob = await response.blob();
      setCropping(new File([blob], "image", { type: blob.type || "image/png" }));
    } catch {
      setError("Couldn't load the current image to crop — upload it again to re-crop.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center gap-3">
        {value ? (
          <img
            src={withImageSize(value, "sm")}
            alt=""
            className={cn("size-16 rounded-lg object-cover", previewClassName)}
          />
        ) : (
          <div
            className={cn(
              "flex size-16 items-center justify-center rounded-lg border border-dashed border-border text-muted-foreground",
              previewClassName
            )}
          >
            <ImageIcon className="size-5" aria-hidden />
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            aria-label={value ? "Replace image" : "Upload image"}
            accept={accept}
            className="hidden"
            onChange={handleFile}
            disabled={disabled || busy}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={busy}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {!busy ? <Upload aria-hidden /> : null}
            {value ? "Replace" : "Upload"}
          </Button>
          {value && aspect && !busy ? (
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={recrop}>
              <Crop aria-hidden />
              Crop
            </Button>
          ) : null}
          {value && !busy ? (
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}>
              <X aria-hidden />
              Remove
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      {aspect ? (
        <ImageCropDialog
          file={cropping}
          aspect={aspect}
          title={cropTitle}
          onCancel={() => setCropping(null)}
          onCrop={(cropped) => {
            setCropping(null);
            void send(cropped);
          }}
        />
      ) : null}
    </div>
  );
}
