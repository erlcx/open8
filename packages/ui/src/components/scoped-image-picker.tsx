import * as React from "react";
import { Check, ImageIcon, ImagePlus, Sparkles, Upload, X } from "lucide-react";

import { cn, withImageSize } from "../lib/utils";
import { Button } from "./button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "./dialog";
import { Dropzone } from "./dropzone";
import { ImageCropDialog, type ImageAspect } from "./image-cropper";
import { EmptyState, ErrorState, LoadingState } from "./states";
import { Spinner } from "./spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

export interface ScopedPickerImage {
  id: string;
  url: string;
  label?: string | null;
}

export interface ScopedImagePickerProps {
  /** Current image URL, or null when none is set. */
  value: string | null;
  /** Called with the chosen URL, or null when removed. */
  onChange: (url: string | null) => void;
  /** Uploads a file and resolves to its public URL (+ CDN key for registration). */
  upload: (file: File) => Promise<{ url: string; key: string | null }>;
  /** Loads reusable community images + platform defaults for the "Choose existing"
   * and "Defaults" tabs. Omitted/`browsable=false` ⇒ upload-only (sensitive scopes). */
  browse?: () => Promise<{ images: ScopedPickerImage[]; defaults: ScopedPickerImage[] }>;
  /** Registers a fresh upload into the scoped library (best-effort). */
  onRegister?: (input: { url: string; key: string | null }) => Promise<void> | void;
  /** When false, only Upload/Remove are offered (no library or defaults). */
  browsable?: boolean;
  disabled?: boolean;
  className?: string;
  previewClassName?: string;
  accept?: string;
  /** Dialog heading, e.g. "Choose rank insignia". */
  title?: string;
  /**
   * When set, an uploaded file is cropped to this width÷height first. Only applies
   * to uploads — a library or platform-default image is already the right shape.
   */
  aspect?: ImageAspect;
}

const DEFAULT_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
const ACCEPT_HINT = "PNG, JPEG, WebP or GIF · up to 8 MB";

/**
 * A scoped image control: a preview plus a picker dialog to upload a new image,
 * reuse an existing community image, or pick a built-in one. Decoupled from any
 * transport — the caller injects `upload`, `browse`, and `onRegister`. A freshly
 * uploaded image is registered into the scoped library so it becomes reusable.
 * Sensitive scopes pass `browsable={false}` to stay upload-only.
 */
export function ScopedImagePicker({
  value,
  onChange,
  upload,
  browse,
  onRegister,
  browsable = true,
  disabled,
  className,
  previewClassName,
  accept = DEFAULT_ACCEPT,
  title = "Choose an image",
  aspect
}: ScopedImagePickerProps) {
  const inlineInputRef = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [cropping, setCropping] = React.useState<File | null>(null);

  const canBrowse = browsable && Boolean(browse);

  /** Route an upload through the cropper first when the scope has a fixed frame. */
  async function handleUpload(file: File) {
    if (aspect) {
      setError(null);
      setCropping(file);
      return;
    }
    await sendUpload(file);
  }

  async function sendUpload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const uploaded = await upload(file);
      if (onRegister) {
        try {
          await onRegister(uploaded);
        } catch {
          // Registration is a convenience (makes the image reusable); never block
          // the field write on it.
        }
      }
      onChange(uploaded.url);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  const preview = (
    <div
      className={cn(
        "flex size-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-muted",
        previewClassName
      )}
    >
      {value ? (
        <img src={withImageSize(value, "sm")} alt="" className="size-full object-cover" />
      ) : (
        <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
      )}
    </div>
  );

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center gap-3">
        {preview}

        <div className="flex flex-wrap items-center gap-2">
          {canBrowse ? (
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button type="button" variant="outline" size="sm" loading={busy} disabled={disabled}>
                  {!busy ? <ImagePlus aria-hidden /> : null}
                  {value ? "Change image" : "Add image"}
                </Button>
              </DialogTrigger>
              <PickerDialog
                title={title}
                value={value}
                accept={accept}
                busy={busy}
                error={error}
                browse={browse!}
                onUpload={handleUpload}
                onSelect={(url) => {
                  onChange(url);
                  setOpen(false);
                }}
              />
            </Dialog>
          ) : (
            <>
              <input
                ref={inlineInputRef}
                type="file"
                aria-label={value ? "Replace image" : "Upload image"}
                accept={accept}
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void handleUpload(file);
                }}
                disabled={disabled || busy}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={busy}
                disabled={disabled}
                onClick={() => inlineInputRef.current?.click()}
              >
                {!busy ? <Upload aria-hidden /> : null}
                {value ? "Replace" : "Upload"}
              </Button>
            </>
          )}

          {value && !busy ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onChange(null)}
            >
              <X aria-hidden />
              Remove
            </Button>
          ) : null}
        </div>
      </div>

      {error && !open ? <p className="text-xs text-destructive">{error}</p> : null}

      {aspect ? (
        <ImageCropDialog
          file={cropping}
          aspect={aspect}
          title={title}
          onCancel={() => setCropping(null)}
          onCrop={(cropped) => {
            setCropping(null);
            void sendUpload(cropped);
          }}
        />
      ) : null}
    </div>
  );
}

function PickerDialog({
  title,
  value,
  accept,
  busy,
  error,
  browse,
  onUpload,
  onSelect
}: {
  title: string;
  value: string | null;
  accept: string;
  busy: boolean;
  error: string | null;
  browse: () => Promise<{ images: ScopedPickerImage[]; defaults: ScopedPickerImage[] }>;
  onUpload: (file: File) => void;
  onSelect: (url: string) => void;
}) {
  return (
    <DialogContent className="max-w-xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <p className="text-sm text-muted-foreground">
          Upload a new image, reuse one you've already added, or pick a built-in one.
        </p>
      </DialogHeader>

      <Tabs defaultValue="upload">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="upload">
            <Upload aria-hidden className="size-4" />
            Upload
          </TabsTrigger>
          <TabsTrigger value="library">
            <ImageIcon aria-hidden className="size-4" />
            Your images
          </TabsTrigger>
          <TabsTrigger value="defaults">
            <Sparkles aria-hidden className="size-4" />
            Defaults
          </TabsTrigger>
        </TabsList>

        <div className="mt-4 min-h-[300px]">
          <TabsContent value="upload" className="mt-0">
            <div className="relative">
              <Dropzone
                accept={accept}
                disabled={busy}
                onFiles={(files) => files[0] && onUpload(files[0])}
                icon={<ImagePlus aria-hidden />}
                title="Drag & drop or click to upload"
                hint={ACCEPT_HINT}
                className="min-h-[220px]"
              />
              {busy ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/70 backdrop-blur-sm">
                  <Spinner size="lg" />
                  <p className="text-sm text-muted-foreground">Uploading…</p>
                </div>
              ) : null}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Saved to this community's media library so you can reuse it later.
            </p>
            {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
          </TabsContent>

          <PickerLibraryTabs browse={browse} value={value} onSelect={onSelect} />
        </div>
      </Tabs>
    </DialogContent>
  );
}

/**
 * The "Your images" and "Defaults" tab panels, which load the scoped library.
 * Rendered inside `DialogContent`, so it mounts fresh every time the dialog opens
 * and unmounts when it closes — the fetch runs on mount, which keeps a freshly
 * uploaded image visible on reopen without syncing state to the open/close prop.
 */
function PickerLibraryTabs({
  browse,
  value,
  onSelect
}: {
  browse: () => Promise<{ images: ScopedPickerImage[]; defaults: ScopedPickerImage[] }>;
  value: string | null;
  onSelect: (url: string) => void;
}) {
  const [state, setState] = React.useState<{
    status: "loading" | "ready" | "error";
    images: ScopedPickerImage[];
    defaults: ScopedPickerImage[];
  }>({ status: "loading", images: [], defaults: [] });

  React.useEffect(() => {
    let active = true;
    browse()
      .then((data) => {
        if (active) setState({ status: "ready", images: data.images, defaults: data.defaults });
      })
      .catch(() => {
        if (active) setState({ status: "error", images: [], defaults: [] });
      });
    return () => {
      active = false;
    };
  }, [browse]);

  return (
    <>
      <TabsContent value="library" className="mt-0">
        {state.status === "loading" ? (
          <GridLoading />
        ) : state.status === "error" ? (
          <ErrorState title="Couldn't load your images" description="Please try again." />
        ) : state.images.length === 0 ? (
          <EmptyState
            icon={<ImageIcon aria-hidden />}
            title="Nothing here yet"
            description="Images you upload for this field show up here to reuse."
          />
        ) : (
          <ImageGrid items={state.images} value={value} onSelect={onSelect} />
        )}
      </TabsContent>

      <TabsContent value="defaults" className="mt-0">
        {state.status === "loading" ? (
          <GridLoading />
        ) : state.status === "error" ? (
          <ErrorState title="Couldn't load the defaults" description="Please try again." />
        ) : state.defaults.length === 0 ? (
          <EmptyState
            icon={<Sparkles aria-hidden />}
            title="No defaults"
            description="There are no built-in images for this field."
          />
        ) : (
          <ImageGrid items={state.defaults} value={value} onSelect={onSelect} />
        )}
      </TabsContent>
    </>
  );
}

function GridLoading() {
  return (
    <div className="flex min-h-[220px] items-center justify-center">
      <LoadingState label="Loading images…" />
    </div>
  );
}

function ImageGrid({
  items,
  value,
  onSelect
}: {
  items: ScopedPickerImage[];
  value: string | null;
  onSelect: (url: string) => void;
}) {
  return (
    <div className="grid max-h-[300px] grid-cols-3 gap-3 overflow-y-auto p-0.5 sm:grid-cols-4">
      {items.map((item) => {
        const selected = item.url === value;
        return (
          <button
            key={item.id}
            type="button"
            title={item.label ?? undefined}
            aria-label={item.label ?? "Untitled image"}
            aria-pressed={selected}
            onClick={() => onSelect(item.url)}
            className="group flex flex-col gap-1.5 text-left"
          >
            <div
              className={cn(
                "relative aspect-square overflow-hidden bg-muted transition",
                selected
                  ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                  : "ring-1 ring-border group-hover:ring-2 group-hover:ring-primary/50"
              )}
            >
              <img
                src={withImageSize(item.url, "sm")}
                alt={item.label ?? ""}
                className="size-full object-cover"
              />
              {selected ? (
                <span className="absolute right-1.5 top-1.5 rounded-full bg-primary p-1 text-primary-foreground">
                  <Check aria-hidden className="size-3" />
                </span>
              ) : null}
            </div>
            {item.label ? (
              <span className="truncate text-xs text-muted-foreground">{item.label}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
