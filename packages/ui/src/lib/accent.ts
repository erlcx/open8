/** Relative luminance (WCAG) of a `#rrggbb` colour. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const WHITE = "#ffffff";
/** Keep in step with `--background` in styles.css. */
export const PAGE = "#12171c";

/** White or the page's dark: whichever is easier to read on this colour. */
export function textOn(hex: string) {
  const background = luminance(hex);
  return contrast(background, luminance(WHITE)) >= contrast(background, luminance(PAGE))
    ? WHITE
    : PAGE;
}

/**
 * A colour as a fill that stands out from the page: one that would sink into it is mixed
 * with white until its edge can be seen (3:1, the WCAG minimum for a control).
 */
export function visibleFill(hex: string) {
  const page = luminance(PAGE);
  let fill = hex;
  for (let white = 0; contrast(luminance(fill), page) < 3; white += 0.02) {
    fill = `#${[1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16))
      .map((c) => Math.round(c + (255 - c) * white).toString(16).padStart(2, "0"))
      .join("")}`;
  }
  return fill;
}

/** `#rrggbb` as the HSL channels our tokens use. */
function channels(hex: string) {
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
  return `${(h * 60).toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`;
}

/** The tokens that carry the community's colour, for the whole page or a preview of it. */
export function accentVariables(hex: string) {
  const fill = visibleFill(hex);
  return { "--primary": channels(fill), "--primary-foreground": channels(textOn(fill)) };
}

/** Use the community's colour for main actions, or Open8's own with `null`. */
export function applyAccentColor(hex: string | null) {
  const { style } = document.documentElement;
  if (hex) {
    for (const [name, value] of Object.entries(accentVariables(hex))) style.setProperty(name, value);
  } else {
    style.removeProperty("--primary");
    style.removeProperty("--primary-foreground");
  }
}
