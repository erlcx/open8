import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/**
 * Bundle the shell's OWN brand mark into the renderer.
 *
 * The wordmark is chrome, not content: fetching
 * it from the CDN at runtime meant the app's own frame rendered broken images when
 * the CDN was unreachable — including the offline case the desktop app exists for.
 * User-uploaded community logos still come from the CDN, because they have to.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const originals = join(root, "../../assets");
const out = join(root, "src/renderer/assets");

mkdirSync(out, { recursive: true });

// Generated at ~2x the largest rendered size: the wordmark shows at 20px in the
// titlebar and 64px on the sign-in page.
const sources = [
  ["Open8.svg", "open8-wordmark.webp", { height: 160 }]
];

for (const [source, file, resize] of sources) {
  await sharp(join(originals, source))
    .resize({ ...resize, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 92, alphaQuality: 100 })
    .toFile(join(out, file));
}

console.log(`Generated ${sources.length} renderer brand assets.`);
