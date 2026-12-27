/** Contrast the accent keeps against the page: the WCAG minimum for text. */
const MIN_CONTRAST = 4.5;

/** Relative luminance (WCAG) of a colour given as 0–1 RGB channels. */
function luminance(rgb: readonly number[]) {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hslToRgb(h: number, s: number, l: number) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
}

function hexToHsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  const l = max - range / 2;
  const s = range === 0 ? 0 : range / (1 - Math.abs(2 * l - 1));
  const h =
    range === 0
      ? 0
      : max === r
        ? ((g - b) / range + 6) % 6
        : max === g
          ? (b - r) / range + 2
          : (r - g) / range + 4;
  return [h * 60, s * 100, l * 100].map((value) => Math.round(value * 10) / 10);
}

/** Keep in step with `--background` in styles.css. */
const PAGE_LUMINANCE = luminance(hslToRgb(220, 12, 5));

/**
 * A `#rrggbb` colour as the HSL channels our tokens use. The accent colours text as
 * well as shapes, so one too dark to read on the page is lightened until it can be.
 */
export function accentChannels(hex: string) {
  const [h, s, l] = hexToHsl(hex);
  let lightness = l;
  while ((luminance(hslToRgb(h, s, lightness)) + 0.05) / (PAGE_LUMINANCE + 0.05) < MIN_CONTRAST) {
    lightness += 0.5;
  }
  return `${h} ${s}% ${lightness}%`;
}

/** Swap the product's own accent for the community's, or put it back with `null`. */
export function applyAccentColor(hex: string | null) {
  const { style } = document.documentElement;
  if (hex) {
    style.setProperty("--info", accentChannels(hex));
    // An accent readable on the page is a background the page colour is readable on.
    style.setProperty("--info-foreground", "var(--background)");
  } else {
    style.removeProperty("--info");
    style.removeProperty("--info-foreground");
  }
}
