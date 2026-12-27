import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pngToIco from "png-to-ico";
import sharp from "sharp";

/**
 * Generate the desktop app + tray icons from the shared brand assets.
 *  - build/icon.png (1024): app icon — a dark brand tile with the white OpenTen8 logo,
 *    inset per Apple's icon grid (artwork ≈824/1024 with margin around it; a
 *    full-bleed icon looks oversized in the macOS dock). electron-builder derives
 *    .icns from it on mac.
 *  - build/icon.ico:        Windows app/installer icon. It uses the same artwork
 *    without Apple's transparent outer inset so it fills the Windows icon box.
 *  - resources/tray[@2x].png: menu-bar/tray icon from OpenTen8WhiteOnTran.png — white
 *    on TRANSPARENT, because macOS template images render from the alpha channel
 *    only; an opaque tile becomes a solid blob.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const assets = join(root, "../../assets");

mkdirSync(join(root, "build"), { recursive: true });
mkdirSync(join(root, "resources"), { recursive: true });

const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const logoSource = join(assets, "OpenTen8WhiteOnTran.png");

/** Compose a rounded dark tile + centered logo at a platform-specific inset. */
async function appIcon(canvas, tileScale, radiusScale) {
  const tile = Math.round(canvas * tileScale);
  const radius = Math.round(tile * radiusScale);
  const inset = Math.round((canvas - tile) / 2);
  const tileSvg = Buffer.from(
    `<svg width="${canvas}" height="${canvas}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect x="${inset}" y="${inset}" width="${tile}" height="${tile}" rx="${radius}" fill="#1D222B"/>` +
      `</svg>`
  );
  const logoSize = Math.round(tile * 0.66);
  const logo = await sharp(logoSource)
    .resize(logoSize, logoSize, { fit: "contain", background: transparent })
    .png()
    .toBuffer();
  return sharp(tileSvg).composite([{ input: logo, gravity: "center" }]).png();
}

// macOS applies its own icon mask and expects artwork inset on the 1024px canvas.
await (await appIcon(1024, 824 / 1024, 185 / 824)).toFile(join(root, "build/icon.png"));

// Windows already provides spacing around taskbar/start-menu icons. Fill the
// source canvas so the OpenTen8 tile does not look undersized beside native apps.
writeFileSync(
  join(root, "build/icon.ico"),
  await pngToIco(await (await appIcon(256, 1, 48 / 256)).toBuffer())
);

// Tray icon: 22pt menu-bar size at 1x and 2x (Electron picks @2x up automatically).
for (const [size, name] of [
  [22, "tray.png"],
  [44, "tray@2x.png"]
]) {
  await sharp(logoSource)
    .resize(size, size, { fit: "contain", background: transparent })
    .png()
    .toFile(join(root, "resources", name));
}

/**
 * Tray state variants. One static icon looked identical connected, muted and
 * transmitting — the tray's whole job is to say which. macOS renders template
 * images from the ALPHA channel only, so the states differ by shape: the mark is
 * inset, a transparent notch is cut out of it, and a badge sits in the notch —
 * solid while live, a ring while muted or deafened.
 */
async function trayVariant(size, badge) {
  const markSize = Math.round(size * 0.84);
  const mark = await sharp(logoSource)
    .resize(markSize, markSize, { fit: "contain", background: transparent })
    .png()
    .toBuffer();
  const radius = size * 0.22;
  const cx = size - radius;
  const cy = size - radius;
  const svg = (body) =>
    Buffer.from(
      `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`
    );
  const layers = [
    { input: mark, left: 0, top: 0 },
    // Cut a gap so the badge reads as a separate glyph against the mark.
    { input: svg(`<circle cx="${cx}" cy="${cy}" r="${radius * 1.35}" fill="#fff"/>`), blend: "dest-out" },
    { input: svg(`<circle cx="${cx}" cy="${cy}" r="${radius}" fill="#fff"/>`) }
  ];
  if (badge === "ring") {
    layers.push({
      input: svg(`<circle cx="${cx}" cy="${cy}" r="${radius * 0.45}" fill="#fff"/>`),
      blend: "dest-out"
    });
  }
  return sharp({
    create: { width: size, height: size, channels: 4, background: transparent }
  })
    .composite(layers)
    .png();
}

for (const [size, suffix] of [
  [22, ""],
  [44, "@2x"]
]) {
  await (await trayVariant(size, "solid")).toFile(join(root, "resources", `tray-live${suffix}.png`));
  await (await trayVariant(size, "ring")).toFile(join(root, "resources", `tray-muted${suffix}.png`));
}

console.log("Generated desktop icons.");
