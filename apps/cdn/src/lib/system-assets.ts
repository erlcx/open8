import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { headObjectMeta, publicUrl, putObjectWithMeta } from "./storage";

/**
 * Platform-shipped assets: system defaults and first-party branding. Each group
 * has a checked-in manifest under `apps/cdn/assets/<namespace>` and is synced into
 * the bucket under deterministic, cache-safe `<namespace>/<id>/<version>.<ext>`
 * keys on boot. They are never editable or deletable by a community.
 */

export interface SystemAssetEntry {
  id: string;
  label: string;
  file: string;
  contentType: string;
  width: number;
  height: number;
  purposes: string[];
  version: string;
  hash: string;
  metadata?: Record<string, unknown>;
}

interface SystemAssetManifest {
  version: number;
  assets: SystemAssetEntry[];
}

/** A manifest entry resolved to its stable storage key + public CDN URL. */
export interface ResolvedSystemAsset extends SystemAssetEntry {
  namespace: AssetNamespace;
  key: string;
  url: string;
}

type AssetNamespace = "system" | "branding";

const EXTENSION_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
};

// Resolve the assets folder relative to this module. Works both in dev (tsx runs
// from src/lib) and in the tsup build (a single dist/server.js), and can be
// overridden explicitly for unusual deploy layouts.
function resolveAssetsDir(namespace: AssetNamespace): string {
  const override =
    namespace === "system" ? process.env.SYSTEM_ASSETS_DIR : process.env.BRANDING_ASSETS_DIR;
  if (override) return override;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, `../../assets/${namespace}`), // dev: src/lib -> apps/cdn/assets/*
    join(here, `../assets/${namespace}`), // build: dist -> apps/cdn/assets/*
    join(here, `../../../assets/${namespace}`)
  ];
  return candidates.find((dir) => existsSync(join(dir, "manifest.json"))) ?? candidates[0];
}

let cache: {
  resolved: ResolvedSystemAsset[];
  filesByKey: Map<string, { path: string; contentType: string }>;
} | null = null;

function assetKey(namespace: AssetNamespace, entry: SystemAssetEntry): string {
  const ext = EXTENSION_BY_TYPE[entry.contentType] ?? "bin";
  return `${namespace}/${entry.id}/${entry.version}.${ext}`;
}

async function load(): Promise<NonNullable<typeof cache>> {
  if (cache) return cache;
  const resolved: ResolvedSystemAsset[] = [];
  const filesByKey = new Map<string, { path: string; contentType: string }>();

  for (const namespace of ["system", "branding"] as const) {
    const assetsDir = resolveAssetsDir(namespace);
    let manifest: SystemAssetManifest;
    try {
      const raw = await readFile(join(assetsDir, "manifest.json"), "utf8");
      manifest = JSON.parse(raw) as SystemAssetManifest;
    } catch {
      manifest = { version: 0, assets: [] };
    }
    for (const entry of manifest.assets) {
      const key = assetKey(namespace, entry);
      resolved.push({ ...entry, namespace, key, url: publicUrl(key) });
      filesByKey.set(key, { path: join(assetsDir, entry.file), contentType: entry.contentType });
    }
  }

  cache = { resolved, filesByKey };
  return cache;
}

/** The manifest assets resolved to their stable keys + public CDN URLs. The API
 * seeds its platform-default registry from this (via `GET /v1/system/assets`). */
export async function listSystemAssets(): Promise<ResolvedSystemAsset[]> {
  return (await load()).resolved.filter((asset) => asset.namespace === "system");
}

/** Public first-party branding catalog. Consumers normally construct its
 * versioned URLs synchronously through `@openten8/ui`; this endpoint is useful for
 * inspection and tooling. */
export async function listBrandingAssets(): Promise<ResolvedSystemAsset[]> {
  return (await load()).resolved.filter((asset) => asset.namespace === "branding");
}

/** Read a platform asset's bytes off disk by its storage key, for the folder-serve
 * fallback when the object isn't in the bucket (e.g. dev without a sync). */
export async function readPlatformAssetFile(
  key: string
): Promise<{ body: Buffer; contentType: string } | null> {
  const { filesByKey } = await load();
  const asset = filesByKey.get(key);
  if (!asset) return null;
  try {
    const body = await readFile(asset.path);
    return { body, contentType: asset.contentType };
  } catch {
    return null;
  }
}

/**
 * Copy any missing or changed platform assets into the bucket under their stable
 * keys. Idempotent: an asset is (re)uploaded only when absent or when its stored
 * content hash differs from the manifest, so an unchanged asset is skipped and a
 * version bump lands under a fresh cache-safe key. Best-effort — never blocks boot.
 */
export async function syncPlatformAssets(
  log: { info: (obj: unknown, msg?: string) => void; warn: (obj: unknown, msg?: string) => void }
): Promise<{ uploaded: number; skipped: number; failed: number }> {
  const { resolved } = await load();
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const asset of resolved) {
    try {
      const meta = await headObjectMeta(asset.key);
      if (meta && meta.hash === asset.hash) {
        skipped++;
        continue;
      }
      const file = (await load()).filesByKey.get(asset.key);
      if (!file) throw new Error(`Missing local asset mapping for ${asset.key}`);
      const body = await readFile(file.path);
      await putObjectWithMeta(asset.key, body, asset.contentType, { hash: asset.hash });
      uploaded++;
    } catch (err) {
      failed++;
      log.warn({ err, asset: asset.id }, "failed to sync platform asset");
    }
  }

  log.info({ uploaded, skipped, failed, total: resolved.length }, "platform asset sync complete");
  return { uploaded, skipped, failed };
}
