import { env } from "./env";

/**
 * Ask the CDN to copy an external image into our bucket and return our URL.
 *
 * The CDN's `/v1/internal/images/ingest` is secret-gated and only fetches from an
 * allowlisted set of hosts, so this can't be turned into an SSRF primitive by a
 * caller choosing the URL. Unlike the auth service's avatar cache, nothing is
 * passed as `replaces`: a copy made here belongs to whatever record asked for it
 * and must survive the source account refreshing its own avatar.
 */
export async function ingestExternalImage(sourceUrl: string): Promise<{ url: string; key: string }> {
  const response = await fetch(`${env.cdnServiceUrl}/v1/internal/images/ingest`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-secret": env.internalSecret
    },
    body: JSON.stringify({ url: sourceUrl }),
    signal: AbortSignal.timeout(15_000)
  });

  if (!response.ok) {
    throw new Error(`CDN ingest failed with status ${response.status}`);
  }

  const payload = (await response.json()) as { url?: unknown; key?: unknown };
  if (typeof payload.url !== "string" || !payload.url) {
    throw new Error("CDN ingest did not return a url");
  }

  return { url: payload.url, key: typeof payload.key === "string" ? payload.key : "" };
}
