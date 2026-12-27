// One-off generator for the OpenTen8 CDN system-asset set.
// Rasterizes clean geometric SVG insignia/glyphs to PNG and converts the
// fetched official ER:LC map to WebP, then writes a manifest.json.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = dirname(fileURLToPath(import.meta.url));
// Resolve sharp from the CDN app (apps/cdn/node_modules).
const require = createRequire(join(OUT, "../../"));
const sharp = require("sharp");

// The ER:LC map source PNG (download once — see README). Override with ERLC_MAP_SRC.
const MAP_SRC = process.env.ERLC_MAP_SRC ?? "/tmp/erlc-assets/fall_blank.png";

mkdirSync(OUT, { recursive: true });

const SIZE = 256;

// ---- SVG helpers -----------------------------------------------------------

const GOLD = "#c69749";
const GOLD_EDGE = "#8a6520";

function svg(inner, { bg } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${
    bg ? `<rect x="24" y="24" width="208" height="208" rx="46" fill="${bg}"/>` : ""
  }${inner}</svg>`;
}

// Upward chevrons (police stripes), gold, transparent background.
function chevrons(count) {
  const spacing = 44;
  const armDrop = 42;
  const totalH = armDrop + (count - 1) * spacing;
  const topY = 128 - totalH / 2;
  let paths = "";
  for (let i = 0; i < count; i++) {
    const y = topY + i * spacing;
    paths += `<polyline points="44,${y + armDrop} 128,${y} 212,${y + armDrop}" fill="none" stroke="${GOLD}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return svg(paths);
}

// Vertical rounded bars (lieutenant/captain insignia), gold, transparent.
function bars(count) {
  const w = 34;
  const h = 150;
  const y = 128 - h / 2;
  const gap = 60;
  const xs = count === 1 ? [128] : [128 - gap / 2, 128 + gap / 2];
  const rects = xs
    .map(
      (cx) =>
        `<rect x="${cx - w / 2}" y="${y}" width="${w}" height="${h}" rx="15" fill="${GOLD}" stroke="${GOLD_EDGE}" stroke-width="4"/>`
    )
    .join("");
  return svg(rects);
}

function starPath(cx, cy, outer, inner, points = 5, rot = -Math.PI / 2) {
  let d = "";
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    d += `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)} `;
  }
  return d + "Z";
}

// Single command star, gold, transparent.
function star() {
  return svg(
    `<path d="${starPath(128, 132, 98, 42)}" fill="${GOLD}" stroke="${GOLD_EDGE}" stroke-width="4" stroke-linejoin="round"/>`
  );
}

// ---- Department glyphs: white on a colored rounded tile --------------------

function deptShield(bg) {
  // Rounded police badge/shield.
  const d =
    "M128 40 C 168 58 196 62 208 64 L 208 128 C 208 178 174 208 128 224 C 82 208 48 178 48 128 L 48 64 C 60 62 88 58 128 40 Z";
  return svg(`<path d="${d}" fill="none" stroke="#ffffff" stroke-width="14" stroke-linejoin="round"/><path d="${starPath(128, 132, 40, 17)}" fill="#ffffff"/>`, { bg });
}

function deptFlame(bg) {
  const d =
    "M128 40 C 150 84 190 96 190 148 C 190 188 162 214 128 214 C 94 214 66 188 66 150 C 66 128 80 116 92 122 C 86 96 108 74 128 40 Z";
  return svg(`<path d="${d}" fill="#ffffff"/>`, { bg });
}

// EMS Star of Life: six-spoke rounded asterisk.
function deptStarOfLife(bg) {
  const bar = `<rect x="118" y="46" width="20" height="164" rx="10" fill="#ffffff"/>`;
  let spokes = "";
  for (const angle of [0, 60, 120]) {
    spokes += `<g transform="rotate(${angle} 128 128)">${bar}</g>`;
  }
  return svg(spokes, { bg });
}

function deptHeadset(bg) {
  // Drawn around y≈76..212 then shifted up so the whole headset (headband +
  // earcups + mic) is visually centered in the tile rather than sitting low.
  const glyph =
    `<path d="M76 132 A 52 52 0 0 1 180 132" fill="none" stroke="#ffffff" stroke-width="14" stroke-linecap="round"/>` +
    `<rect x="62" y="126" width="28" height="54" rx="13" fill="#ffffff"/>` +
    `<rect x="166" y="126" width="28" height="54" rx="13" fill="#ffffff"/>` +
    `<path d="M180 180 L180 194 A 12 12 0 0 1 168 206 L 138 206" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round"/>` +
    `<circle cx="128" cy="206" r="11" fill="#ffffff"/>`;
  return svg(`<g transform="translate(0,-16)">${glyph}</g>`, { bg });
}

function deptCivilian(bg) {
  return svg(
    `<circle cx="128" cy="104" r="38" fill="#ffffff"/>` +
      `<path d="M64 206 C 64 166 94 150 128 150 C 162 150 192 166 192 206 Z" fill="#ffffff"/>`,
    { bg }
  );
}

// ---- Asset table -----------------------------------------------------------

const rasterAssets = [
  { id: "rank-chevron-1", label: "Chevron (1)", purposes: ["rank_icon"], svg: chevrons(1) },
  { id: "rank-chevron-2", label: "Chevron (2)", purposes: ["rank_icon"], svg: chevrons(2) },
  { id: "rank-chevron-3", label: "Chevron (3)", purposes: ["rank_icon"], svg: chevrons(3) },
  { id: "rank-bar-1", label: "Bar", purposes: ["rank_icon"], svg: bars(1) },
  { id: "rank-bar-2", label: "Double bar", purposes: ["rank_icon"], svg: bars(2) },
  { id: "rank-star", label: "Command star", purposes: ["rank_icon"], svg: star() },
  { id: "dept-police", label: "Police", purposes: ["department_icon"], svg: deptShield("#1e3a8a") },
  { id: "dept-fire", label: "Fire", purposes: ["department_icon"], svg: deptFlame("#b91c1c") },
  { id: "dept-ems", label: "EMS", purposes: ["department_icon"], svg: deptStarOfLife("#2563eb") },
  { id: "dept-dispatch", label: "Dispatch", purposes: ["department_icon"], svg: deptHeadset("#4338ca") },
  { id: "dept-civilian", label: "Civilian", purposes: ["department_icon"], svg: deptCivilian("#475569") }
];

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex").slice(0, 16);
}

const manifestAssets = [];

for (const a of rasterAssets) {
  const png = await sharp(Buffer.from(a.svg)).resize(SIZE, SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const file = `${a.id}.png`;
  writeFileSync(join(OUT, file), png);
  writeFileSync(join(OUT, `${a.id}.svg`), a.svg);
  manifestAssets.push({
    id: a.id,
    label: a.label,
    file,
    contentType: "image/png",
    width: SIZE,
    height: SIZE,
    purposes: a.purposes,
    version: "1",
    hash: sha256(png)
  });
}

// The ER:LC live-map base image → full-resolution WebP.
const mapPng = readFileSync(MAP_SRC);
const mapMeta = await sharp(mapPng).metadata();
const mapWebp = await sharp(mapPng).webp({ quality: 82 }).toBuffer();
writeFileSync(join(OUT, "erlc-map-fall.webp"), mapWebp);
manifestAssets.push({
  id: "erlc-map-fall",
  label: "ER:LC — Liberty County (Fall)",
  file: "erlc-map-fall.webp",
  contentType: "image/webp",
  width: mapMeta.width,
  height: mapMeta.height,
  purposes: ["cad_map"],
  version: "1",
  hash: sha256(mapWebp),
  metadata: {
    provider: "erlc",
    source: "https://api.erlc.gg/maps/fall_blank.png",
    // World→image calibration for the live map. The world extents map linearly
    // onto the (square) image; a consumer normalizes (x - min)/(max - min).
    // ER:LC's `LocationX`/`LocationZ` are already *pixel* coordinates on this
    // official image, measured from its top-left corner — so the extents are
    // simply 0..<image size> on both axes. Adjustable per community in CAD
    // settings for anyone using a differently cropped base map.
    mapCalibration: {
      worldMinX: 0,
      worldMaxX: mapMeta.width,
      worldMinZ: 0,
      worldMaxZ: mapMeta.height
    }
  }
});

const manifest = {
  version: 1,
  generatedNote:
    "OpenTen8 platform system assets. Raster insignia/glyphs are generated from the sibling .svg sources (standard geometric symbols). The ER:LC map is the official PRC map from api.erlc.gg. Regenerate with apps/cdn/assets/system/generate.mjs.",
  assets: manifestAssets
};
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

console.log(`Wrote ${manifestAssets.length} assets + manifest to ${OUT}`);
for (const a of manifestAssets) console.log(`  ${a.id.padEnd(16)} ${a.file.padEnd(22)} ${a.width}x${a.height} ${a.contentType}`);
