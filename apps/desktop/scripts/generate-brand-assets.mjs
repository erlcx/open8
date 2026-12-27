import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/**
 * Bundle the shell's OWN brand marks into the renderer.
 *
 * The titlebar wordmark and the three product icons are chrome, not content: fetching
 * them from the CDN at runtime meant the app's own frame rendered broken images when
 * the CDN was unreachable — including the offline case the desktop app exists for.
 * User-uploaded community logos still come from the CDN, because they have to.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const originals = join(root, "../../assets");
const out = join(root, "src/renderer/assets");

mkdirSync(out, { recursive: true });

// Generated at ~2x the largest rendered size: the wordmark shows at 20px in the
// titlebar and 64px on the sign-in page; the product icons at 16px.
const sources = [
  ["OpenTen8.png", "openten8-wordmark.webp", { height: 160 }],
  ["8CMSIconTransparent.png", "cms-icon.webp", { height: 64, width: 64 }],
  ["8CADIconTransparent.png", "cad-icon.webp", { height: 64, width: 64 }],
  ["8RADIOIconTransparent.png", "radio-icon.webp", { height: 64, width: 64 }]
];

for (const [source, file, resize] of sources) {
  await sharp(join(originals, source))
    .resize({ ...resize, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 92, alphaQuality: 100 })
    .toFile(join(out, file));
}

console.log(`Generated ${sources.length} renderer brand assets.`);
