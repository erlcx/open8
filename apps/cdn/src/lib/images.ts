import sharp from "sharp";

// Keep RAM low: one libvips worker thread per operation and no in-memory
// operation/file cache. The dominant memory cost is the decoded bitmap, so we
// also bound input pixels and process variants from the (small) source buffer
// using shrink-on-load wherever the source format supports it.
sharp.concurrency(1);
sharp.cache(false);

/** Reject decompression bombs up front (~24 MP, e.g. 6000×4000). */
const MAX_INPUT_PIXELS = 24_000_000;
/** Stored images are smaller (MAX_ORIGINAL_DIM), except our own 5355×5355 ER:LC map. */
const MAX_STORED_PIXELS = 32_000_000;
/** All frames of an animated GIF together, e.g. 200 frames of 500×500. */
const MAX_GIF_PIXELS = 50_000_000;
/** Stored originals are normalized to fit within this box (see normalizeOriginal). */
const MAX_ORIGINAL_DIM = 2048;
/** WebP quality for derived variants. */
const WEBP_QUALITY = 80;

/**
 * Every `?size=` the apps ask for, and its width. A fixed list, because each size of
 * each image is generated and stored for whoever asks first. The numbers are used for
 * Open8's own logos (`brandAssetUrl`) and maps (`GameMap`).
 */
const VARIANT_WIDTHS = new Map([
  ["thumb", 64],
  ["sm", 128],
  ["md", 256],
  ["96", 96],
  ["220", 220],
  ["390", 390],
  ["1024", 1024],
  ["2048", 2048]
]);

export const variantLabels = [...VARIANT_WIDTHS.keys()];

export interface SizeVariant {
  /** The `?size=` value, also used in the variant's storage key. */
  label: string;
  width: number;
}

/** Null for sizes that don't exist, so the caller falls back to the original. */
export function parseSize(label: string | undefined): SizeVariant | null {
  const width = label && VARIANT_WIDTHS.get(label);
  return width ? { label, width } : null;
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
    sharp(source, { limitInputPixels: MAX_STORED_PIXELS, failOn: "none" })
      .rotate() // honor EXIF orientation, then drop the tag
      .resize({ width: variant.width, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer()
  );
}

const FORMATS = ["png", "jpeg", "webp", "gif"];

/** The upload isn't an image we accept, whatever its name or declared type says. */
export class UnsupportedImageError extends Error {}

/**
 * Normalize an uploaded original before storage: decode it, cap its dimensions and strip
 * metadata. This bounds the worst-case decode for every future resize (PNG has
 * no shrink-on-load, so an uncapped original would force a full decode each
 * time) and trims storage. The format is the one the file really has.
 */
export function normalizeOriginal(source: Buffer): Promise<{ body: Buffer; contentType: string }> {
  return withSlot(async () => {
    const { format } = await sharp(source).metadata();
    if (!format || !FORMATS.includes(format)) throw new UnsupportedImageError();

    const image =
      format === "gif"
        ? sharp(source, { animated: true, limitInputPixels: MAX_GIF_PIXELS }).gif({ effort: 1 })
        : sharp(source, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" }).rotate();
    const body = await image
      .resize({ width: MAX_ORIGINAL_DIM, height: MAX_ORIGINAL_DIM, fit: "inside", withoutEnlargement: true })
      .toBuffer();
    return { body, contentType: `image/${format}` };
  });
}
