import { BRAND_ASSET_VERSIONS, type BrandAssetId } from "./branding.generated";

export type BrandAssetSize = "thumb" | "sm" | "md" | "lg" | "xl" | number | `${number}x${number}`;

/** Build an immutable first-party branding URL from an app's configured CDN origin. */
export function brandAssetUrl(
  cdnUrl: string,
  asset: BrandAssetId,
  size?: BrandAssetSize
): string {
  const base = cdnUrl.replace(/\/$/, "");
  const version = BRAND_ASSET_VERSIONS[asset];
  const url = `${base}/branding/${asset}/${version}.webp`;
  return size === undefined ? url : `${url}?size=${encodeURIComponent(String(size))}`;
}

export type { BrandAssetId } from "./branding.generated";
