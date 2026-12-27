import type { FastifyBaseLogger } from "fastify";

import { env } from "./env";

export interface StoredAvatar {
  /** Avatar URL to persist on the user — our CDN copy, or the raw source as a fallback. */
  image: string | null;
  /** The Roblox picture URL this copy was cached from (null when not cached). */
  imageSourceUrl: string | null;
}

/**
 * Decide which avatar to persist for a signing-in user.
 *
 * When the Roblox picture URL is new or has changed since we last cached it, we
 * fetch a copy into our CDN (deleting the previous copy) and store our URL. When
 * it's unchanged, we reuse the stored copy and skip the round-trip. Caching is
 * best-effort: any failure falls back to the raw Roblox URL with no recorded
 * source, so sign-in never breaks and the next login retries.
 */
export async function resolveAvatarImage(
  robloxImageUrl: string | null,
  existing: StoredAvatar | null,
  log: FastifyBaseLogger
): Promise<StoredAvatar> {
  // No Roblox picture — keep whatever we already had rather than orphan it.
  if (!robloxImageUrl) {
    return { image: existing?.image ?? null, imageSourceUrl: existing?.imageSourceUrl ?? null };
  }

  // Unchanged since we last cached it — reuse our stored copy.
  if (existing?.image && existing.imageSourceUrl === robloxImageUrl) {
    return { image: existing.image, imageSourceUrl: existing.imageSourceUrl };
  }

  try {
    const cachedUrl = await cacheAvatar(robloxImageUrl, existing?.image ?? null);
    return { image: cachedUrl, imageSourceUrl: robloxImageUrl };
  } catch (err) {
    log.warn({ err }, "failed to cache Roblox avatar; falling back to source URL");
    // Leave imageSourceUrl null so the next sign-in retries the cache.
    return { image: robloxImageUrl, imageSourceUrl: null };
  }
}

/** Ask the CDN to cache `sourceUrl` into our bucket, deleting `replaces` after. */
async function cacheAvatar(sourceUrl: string, replaces: string | null): Promise<string> {
  const response = await fetch(`${env.cdnServiceUrl}/v1/internal/images/ingest`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-secret": env.internalSecret
    },
    body: JSON.stringify({ url: sourceUrl, replaces }),
    signal: AbortSignal.timeout(15_000)
  });

  if (!response.ok) {
    throw new Error(`CDN ingest failed with status ${response.status}`);
  }

  const payload = (await response.json()) as { url?: string };
  if (!payload.url) {
    throw new Error("CDN ingest did not return a url");
  }

  return payload.url;
}
