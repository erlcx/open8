import * as React from "react";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

import { cn } from "../lib/utils";
import { Button } from "./button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "./dialog";
import { IconButton } from "./icon-button";

/**
 * How a scope's image is displayed, and therefore what the crop box should be.
 * A logo is rendered in square tiles and a banner in a wide strip, so an uncropped
 * upload is letterboxed or centre-cut by CSS with no say from the person who
 * uploaded it — which is what "add crop buttons" is really asking for.
 */
export const IMAGE_ASPECTS = {
  square: 1,
  banner: 16 / 5
} as const;

export type ImageAspect = number;

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
/** Longest edge of the exported image; keeps a 6000px phone photo from being stored whole. */
const MAX_OUTPUT_EDGE = 1600;

interface Offset {
  x: number;
  y: number;
}

export interface ImageCropDialogProps {
  /** The image being cropped. The dialog is open whenever this is set. */
  file: File | null;
  /** Width ÷ height the crop is locked to. */
  aspect: ImageAspect;
  /** Cropped result, as a file ready to upload. */
  onCrop: (file: File) => void;
  /** Dismissed without cropping. */
  onCancel: () => void;
  title?: string;
}

/**
 * Crop-before-upload: drag to reposition, zoom to fill, exported at the target
 * aspect. Canvas-only and dependency-free — the source never leaves the browser
 * until the caller uploads the result.
 */
export function ImageCropDialog({
  file,
  aspect,
  onCrop,
  onCancel,
  title = "Crop image"
}: ImageCropDialogProps) {
  const [src, setSrc] = React.useState<string | null>(null);
  const [image, setImage] = React.useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = React.useState(MIN_ZOOM);
  const [offset, setOffset] = React.useState<Offset>({ x: 0, y: 0 });
  const [frame, setFrame] = React.useState<{ width: number; height: number } | null>(null);
  const [busy, setBusy] = React.useState(false);
  /** The browser couldn't decode the chosen file (HEIC off a phone, a renamed file). */
  const [failed, setFailed] = React.useState(false);

  // State, not a ref: the dialog mounts its content after `src` is set, and the effect
  // that measures the frame has to run again once it's there.
  const [frameElement, setFrameElement] = React.useState<HTMLDivElement | null>(null);
  const drag = React.useRef<{ pointerId: number; x: number; y: number } | null>(null);

  // Object URLs are a resource, not a string — revoke on every file change or the
  // blobs pile up for as long as the page is open.
  React.useEffect(() => {
    if (!file) {
      setSrc(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Reset the transform whenever a new image comes in, so the previous crop's
  // zoom doesn't carry over onto an unrelated picture.
  React.useEffect(() => {
    setImage(null);
    setFailed(false);
    setZoom(MIN_ZOOM);
    setOffset({ x: 0, y: 0 });
  }, [src]);

  React.useEffect(() => {
    if (!src) return;
    let cancelled = false;
    const element = new Image();
    // Without the error branch a file the browser can't decode leaves an empty
    // frame and no explanation, which looks exactly like a broken cropper. The
    // cancel flag stops a slow load from overwriting a newer pick.
    element.onload = () => {
      if (!cancelled) setImage(element);
    };
    element.onerror = () => {
      if (!cancelled) setFailed(true);
    };
    element.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  React.useEffect(() => {
    if (!frameElement) return;
    // Measure once up front as well as on resize. `cover` needs a non-zero frame,
    // so if the observer's first delivery is ever missed the preview stays blank
    // even though the image decoded fine.
    const rect = frameElement.getBoundingClientRect();
    if (rect.width > 0) setFrame({ width: rect.width, height: rect.height });

    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setFrame({ width, height });
    });
    observer.observe(frameElement);
    return () => observer.disconnect();
  }, [frameElement]);

  /**
   * The image's rendered size at zoom 1: scaled to *cover* the crop frame, so
   * there is never a gap at the edges to export as transparent pixels.
   */
  const cover = React.useMemo(() => {
    if (!image || !frame || frame.width === 0) return null;
    const scale = Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight);
    return { width: image.naturalWidth * scale, height: image.naturalHeight * scale, scale };
  }, [image, frame]);

  /** Clamp the pan so the scaled image always covers the frame. */
  const clampOffset = React.useCallback(
    (next: Offset, atZoom: number): Offset => {
      if (!cover || !frame) return next;
      const slackX = Math.max(0, (cover.width * atZoom - frame.width) / 2);
      const slackY = Math.max(0, (cover.height * atZoom - frame.height) / 2);
      return {
        x: Math.min(slackX, Math.max(-slackX, next.x)),
        y: Math.min(slackY, Math.max(-slackY, next.y))
      };
    },
    [cover, frame]
  );

  React.useEffect(() => {
    setOffset((current) => clampOffset(current, zoom));
  }, [clampOffset, zoom]);

  function changeZoom(next: number) {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    setZoom(clamped);
    setOffset((current) => clampOffset(current, clamped));
  }

  function reset() {
    setZoom(MIN_ZOOM);
    setOffset({ x: 0, y: 0 });
  }

  async function handleCrop() {
    if (!file || !image || !cover || !frame) return;
    setBusy(true);
    try {
      const cropped = await renderCrop({ file, image, cover, frame, zoom, offset });
      onCrop(cropped);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(file)} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Drag to reposition, zoom to fill the frame.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div
            ref={setFrameElement}
            className={cn(
              "relative w-full select-none overflow-hidden border border-border bg-muted",
              image ? "cursor-grab active:cursor-grabbing" : ""
            )}
            style={{ aspectRatio: String(aspect) }}
            onPointerDown={(event) => {
              if (!image) return;
              drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const active = drag.current;
              if (!active || active.pointerId !== event.pointerId) return;
              const dx = event.clientX - active.x;
              const dy = event.clientY - active.y;
              active.x = event.clientX;
              active.y = event.clientY;
              setOffset((current) => clampOffset({ x: current.x + dx, y: current.y + dy }, zoom));
            }}
            onPointerUp={(event) => {
              if (drag.current?.pointerId === event.pointerId) drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          >
            {src && cover ? (
              <img
                src={src}
                alt=""
                draggable={false}
                className="absolute left-1/2 top-1/2 max-w-none"
                style={{
                  width: cover.width,
                  height: cover.height,
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom})`
                }}
              />
            ) : failed ? (
              <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
                That file couldn&apos;t be opened. Try a PNG, JPEG or WebP.
              </p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <IconButton
              label="Zoom out"
              size="sm"
              variant="secondary"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => changeZoom(zoom / 1.25)}
            >
              <ZoomOut />
            </IconButton>
            <input
              type="range"
              aria-label="Zoom"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.01}
              value={zoom}
              onChange={(event) => changeZoom(Number(event.target.value))}
              className="h-1 flex-1 cursor-pointer appearance-none rounded bg-border accent-primary"
            />
            <IconButton
              label="Zoom in"
              size="sm"
              variant="secondary"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => changeZoom(zoom * 1.25)}
            >
              <ZoomIn />
            </IconButton>
            <IconButton
              label="Reset"
              size="sm"
              variant="secondary"
              disabled={zoom === MIN_ZOOM && offset.x === 0 && offset.y === 0}
              onClick={reset}
            >
              <RotateCcw />
            </IconButton>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={handleCrop} loading={busy} disabled={!image}>
            Crop &amp; use
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Map the on-screen transform back onto the source pixels and draw that region.
 * Everything on screen is in "cover" space, so one scale factor converts a frame
 * distance into a natural-image distance.
 */
async function renderCrop({
  file,
  image,
  cover,
  frame,
  zoom,
  offset
}: {
  file: File;
  image: HTMLImageElement;
  cover: { width: number; height: number; scale: number };
  frame: { width: number; height: number };
  zoom: number;
  offset: Offset;
}): Promise<File> {
  const displayScale = cover.scale * zoom;
  const sourceWidth = frame.width / displayScale;
  const sourceHeight = frame.height / displayScale;
  // The frame's centre in source pixels: the image centre, less the pan.
  const centreX = image.naturalWidth / 2 - offset.x / displayScale;
  const centreY = image.naturalHeight / 2 - offset.y / displayScale;

  // Export at the crop region's own resolution, not the on-screen frame's — the
  // preview is a few hundred CSS pixels wide, and rendering to that would throw
  // away most of a photo. Capped so a 6000px source doesn't get stored whole, and
  // never upscaled past what the source actually has.
  const outputScale = Math.min(1, MAX_OUTPUT_EDGE / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sourceWidth * outputScale));
  canvas.height = Math.max(1, Math.round(sourceHeight * outputScale));

  const context = canvas.getContext("2d");
  if (!context) return file;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    centreX - sourceWidth / 2,
    centreY - sourceHeight / 2,
    sourceWidth,
    sourceHeight,
    0,
    0,
    canvas.width,
    canvas.height
  );

  // PNG keeps transparency for logos; anything else is far smaller as JPEG.
  const transparent = file.type === "image/png";
  const type = transparent ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, transparent ? undefined : 0.9)
  );
  if (!blob) return file;

  const name = file.name.replace(/\.[^.]+$/, "") || "image";
  return new File([blob], `${name}.${transparent ? "png" : "jpg"}`, { type });
}
