import { db, schema } from "@openten8/db";
import { imageScopes, type ImageScope } from "@openten8/types";

import { env } from "./env";

/**
 * Seed/refresh the platform default-asset registry (`platform_image_assets`) from
 * the CDN's system-asset manifest. Runs on API boot (idempotent) so fresh
 * deployments have default rank insignia, department icons, and the ER:LC live map
 * available to pickers without any manual step. The CDN owns the bytes + manifest
 * and resolves each asset to a public URL; this only mirrors that metadata into the
 * DB so the API can join defaults into scoped pickers. Best-effort — never blocks boot.
 */

interface CdnSystemAsset {
  id: string;
  label: string;
  url: string;
  key: string;
  contentType: string;
  width?: number;
  height?: number;
  purposes: string[];
  version: string;
  hash: string;
  metadata?: Record<string, unknown>;
}

function coercePurposes(purposes: string[]): ImageScope[] {
  const known = new Set<string>(imageScopes);
  return purposes.filter((purpose): purpose is ImageScope => known.has(purpose));
}

interface SeedLog {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}

/**
 * Seed once, retrying in the background while the CDN is unreachable. A deploy
 * where the API boots before the CDN would otherwise leave the registry empty
 * until the next restart — and an empty registry is invisible until something
 * that depends on it (the CAD live map's default ER:LC base map) silently has no
 * image. Never blocks boot.
 */
export function seedPlatformImageAssetsWithRetry(
  log: SeedLog,
  { attempts = 10, delayMs = 30_000 }: { attempts?: number; delayMs?: number } = {}
): void {
  void (async () => {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        if (await seedPlatformImageAssets(log)) return;
      } catch (err) {
        log.warn({ err, attempt }, "platform default-asset seed failed");
      }
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    log.warn({ attempts }, "gave up seeding the platform default-asset registry");
  })();
}

/** Returns false when the CDN manifest couldn't be read (caller may retry). */
export async function seedPlatformImageAssets(log: SeedLog): Promise<boolean> {
  let assets: CdnSystemAsset[];
  try {
    const response = await fetch(`${env.cdnServiceUrl}/v1/system/assets`);
    if (!response.ok) {
      throw new Error(`CDN responded ${response.status}`);
    }
    const data = (await response.json()) as { assets?: CdnSystemAsset[] };
    assets = data.assets ?? [];
  } catch (err) {
    log.warn({ err }, "could not load CDN system-asset manifest; will retry");
    return false;
  }

  let synced = 0;
  for (const asset of assets) {
    await db
      .insert(schema.platformImageAssets)
      .values({
        id: asset.id,
        label: asset.label,
        url: asset.url,
        cdnKey: asset.key,
        purposes: coercePurposes(asset.purposes),
        contentType: asset.contentType,
        width: asset.width ?? null,
        height: asset.height ?? null,
        version: asset.version,
        hash: asset.hash,
        metadata: asset.metadata ?? {}
      })
      .onConflictDoUpdate({
        target: schema.platformImageAssets.id,
        set: {
          label: asset.label,
          url: asset.url,
          cdnKey: asset.key,
          purposes: coercePurposes(asset.purposes),
          contentType: asset.contentType,
          width: asset.width ?? null,
          height: asset.height ?? null,
          version: asset.version,
          hash: asset.hash,
          metadata: asset.metadata ?? {},
          updatedAt: new Date()
        }
      });
    synced++;
  }

  log.info({ synced, total: assets.length }, "platform default-asset registry seeded");
  return true;
}
