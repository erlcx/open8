import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** Our own type styles, which would otherwise be dropped next to any text colour. */
const twMerge = extendTailwindMerge({
  extend: { classGroups: { "text-style": ["text-label", "text-callsign"] } }
} as Parameters<typeof extendTailwindMerge>[0]);

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Append a CDN `?size=` hint to an image URL so the CDN serves a resized WebP
 * variant. Accepts a named preset ("thumb"/"sm"/"md"/"lg"/"xl"), a bare width,
 * or explicit `WxH`. No-ops for local previews (blob:/data:) and any URL that
 * already carries a query string, so it's safe to apply broadly.
 */
export function withImageSize(src: string, size: string): string {
  if (src.startsWith("blob:") || src.startsWith("data:") || src.includes("?")) {
    return src;
  }
  return `${src}?size=${encodeURIComponent(size)}`;
}
