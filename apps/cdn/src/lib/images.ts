import sharp from "sharp";

// Keep RAM low: one libvips worker thread per operation and no in-memory
// operation/file cache. The dominant memory cost is the decoded bitmap, so we
// also bound input pixels and process variants from the (small) source buffer
// using shrink-on-load wherever the source format supports it.
sharp.concurrency(1);
sharp.cache(false);

/** Reject decompression bombs up front (~24 MP, e.g. 6000×4000). */
const MAX_INPUT_PIXELS = 24_000_000;
/** Hard ceiling on any single variant dimension — also caps custom sizes. */
const MAX_VARIANT_DIM = 2048;
/** Stored originals are normalized to fit within this box (see normalizeOriginal). */
const MAX_ORIGINAL_DIM = 2048;
/** WebP quality for derived variants. */
const WEBP_QUALITY = 80;

/** Named width presets. Custom `WxH` / `W` sizes are also accepted (see parseSize). */
const SIZE_PRESETS: Record<string, number> = {
  thumb: 64,
  sm: 128,
  md: 256,
  lg: 512,
  xl: 1024
};

export interface SizeVariant {
  /** Stable token used in the variant's storage key (e.g. "sm", "150x120"). */
  label: string;
  width: number;
  height?: number;
  /** "inside" preserves aspect (width-only requests); "cover" fills an explicit box. */
  fit: "inside" | "cover";
}

/**
 * Resolve a `?size=` value into a variant. Accepts a named preset, a bare width
 * (`256`), or explicit dimensions (`150x120`). Returns null for absent/invalid
 * values so the caller can fall back to the original. The MAX_VARIANT_DIM cap
 * keeps custom sizes from generating unbounded work or storage.
 */
export function parseSize(raw: string | undefined | null): SizeVariant | null {
  if (!raw) return null;
  const value = raw.toLowerCase().trim();

  const preset = SIZE_PRESETS[value];
  if (preset != null) {
    return { label: value, width: preset, fit: "inside" };
  }

  const match = /^(\d{1,5})(?:x(\d{1,5}))?$/.exec(value);
  if (!match) return null;

  const width = Number(match[1]);
  const height = match[2] != null ? Number(match[2]) : undefined;
  if (width < 1 || width > MAX_VARIANT_DIM) return null;
  if (height != null && (height < 1 || height > MAX_VARIANT_DIM)) return null;

  return height != null
    ? { label: `${width}x${height}`, width, height, fit: "cover" }
    : { label: `${width}`, width, fit: "inside" };
}

// Bound concurrent sharp pipelines so N parallel cache-misses can't multiply
// peak memory. Generation is the only heavy CPU/RAM work in the service.
const MAX_CONCURRENT_OPS = 2;
let active = 0;
const queue: Array<() => void> = [];

function pump() {
  if (active >= MAX_CONCURRENT_OPS || queue.length === 0) return;
  active += 1;
  queue.shift()!();
}

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  await new Promise<void>((resolve) => {
    queue.push(resolve);
    pump();
  });
  try {
    return await fn();
  } finally {
    active -= 1;
    pump();
  }
}

/** Resize the source image to a WebP variant. Reads the source fresh to benefit
 * from shrink-on-load, keeping peak memory to roughly a single output. */
export function resizeToWebp(source: Buffer, variant: SizeVariant): Promise<Buffer> {
  return withSlot(() =>
    sharp(source, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" })
      .rotate() // honor EXIF orientation, then drop the tag
      .resize({
        width: variant.width,
        height: variant.height,
        fit: variant.fit,
        withoutEnlargement: true
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer()
  );
}

/**
 * Normalize an uploaded original before storage: cap its dimensions and strip
 * metadata. This bounds the worst-case decode for every future resize (PNG has
 * no shrink-on-load, so an uncapped original would force a full decode each
 * time) and trims storage. Format is preserved. Animated GIFs are left as-is.
 */
export function normalizeOriginal(source: Buffer, contentType: string): Promise<Buffer> {
  if (contentType === "image/gif") return Promise.resolve(source);
  return withSlot(() =>
    sharp(source, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" })
      .rotate()
      .resize({ width: MAX_ORIGINAL_DIM, height: MAX_ORIGINAL_DIM, fit: "inside", withoutEnlargement: true })
      .toBuffer()
  );
}
