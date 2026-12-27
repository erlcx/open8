import "./lib/load-env";
import type { Readable } from "node:stream";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { isInternalSecret } from "@open8/service-config";
import { closeOnSignal, createLimiter, isWriteFromAnotherSite } from "@open8/service-config/server";

import { env } from "./lib/env";
import {
  normalizeOriginal,
  parseSize,
  resizeToWebp,
  UnsupportedImageError,
  type SizeVariant
} from "./lib/images";
import {
  buildImageKey,
  deleteImage,
  getObject,
  getOrCreateVariant,
  isOriginalKey,
  keyFromPublicUrl,
  publicUrl,
  putImage,
  storageProblem
} from "./lib/storage";
import { canUpload, resolveSession } from "./lib/session";
import {
  listBrandingAssets,
  listSystemAssets,
  readPlatformAssetFile,
  syncPlatformAssets
} from "./lib/system-assets";

const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";
const notFound = { error: { code: "not_found", message: "Image not found" } };

function isPackagedAssetKey(key: string): boolean {
  return key.startsWith("system/") || key.startsWith("branding/");
}

/** Preserve exact `?size=` semantics during first boot or an object-storage
 * outage by deriving the variant from the packaged fallback instead. */
async function localPlatformVariant(key: string, variant: SizeVariant): Promise<Buffer | null> {
  if (!isPackagedAssetKey(key)) return null;
  const local = await readPlatformAssetFile(key);
  return local ? resizeToWebp(local.body, variant) : null;
}

// Hosts the internal ingest route is allowed to fetch from. Avatars come from
// Roblox's CDN; restricting the scheme + host keeps this secret-gated route from
// being repurposed for SSRF against arbitrary or internal addresses.
const ALLOWED_INGEST_HOSTS = ["rbxcdn.com", "roblox.com"];

function isAllowedIngestUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_INGEST_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

const badImage = (error: unknown) => ({
  error: {
    code: "validation_error",
    message:
      error instanceof UnsupportedImageError
        ? "Unsupported image type. Use PNG, JPEG, WebP, or GIF."
        : "The image could not be processed. It may be damaged or too large."
  }
});

/** How many images one account can store. */
const uploadAllowed = createLimiter(10 * 60_000, 60);

const app = Fastify({ logger: true, trustProxy: "loopback" });

await app.register(cors, {
  origin: env.corsOrigins,
  credentials: true
});

await app.register(multipart, {
  limits: { fileSize: env.maxUploadBytes, files: 1 }
});

app.addHook("onRequest", async (request, reply) => {
  reply.header("x-content-type-options", "nosniff");
  if (isWriteFromAnotherSite(request)) {
    return reply
      .status(403)
      .send({ error: { code: "forbidden", message: "This request came from another site" } });
  }
});

async function requireInternalSecret(request: FastifyRequest, reply: FastifyReply) {
  if (!isInternalSecret(request.headers["x-internal-secret"])) {
    return reply
      .status(401)
      .send({ error: { code: "unauthorized", message: "Invalid internal secret" } });
  }
}

app.get("/health", async () => ({ ok: true, service: "open8-cdn" }));

/** For the CMS status page, asked for by the API. */
app.get("/v1/internal/status", { preHandler: requireInternalSecret }, async () => ({
  missing: [],
  problem: await storageProblem()
}));

/** Platform system-asset catalog (default rank insignia, department icons, and the
 * ER:LC live-map image) resolved to stable public URLs. Public, read-only metadata;
 * the platform API seeds its default-asset registry from this on boot. */
app.get("/v1/system/assets", async () => {
  const assets = await listSystemAssets();
  return { assets };
});

/** Public read-only catalog of first-party Open8 branding assets. */
app.get("/v1/branding/assets", async () => {
  const assets = await listBrandingAssets();
  return { assets };
});

/** Authenticated image upload. Stores the image and returns its public URL. */
app.post("/v1/images", async (request, reply) => {
  const session = await resolveSession(request);
  if (!session) {
    return reply.status(401).send({ error: { code: "unauthorized", message: "Sign in to upload images" } });
  }
  if (!(await canUpload(session.user.id))) {
    return reply
      .status(403)
      .send({ error: { code: "forbidden", message: "Only members can upload images" } });
  }
  if (!uploadAllowed(session.user.id)) {
    return reply.status(429).send({
      error: { code: "rate_limited", message: "That's a lot of images. Try again in a few minutes." }
    });
  }

  const file = await request.file();
  if (!file) {
    return reply.status(400).send({ error: { code: "validation_error", message: "No file was uploaded" } });
  }

  let buffer: Buffer;
  try {
    buffer = await file.toBuffer();
  } catch {
    return reply
      .status(413)
      .send({ error: { code: "payload_too_large", message: "Image exceeds the maximum upload size" } });
  }

  let image: Awaited<ReturnType<typeof normalizeOriginal>>;
  try {
    image = await normalizeOriginal(buffer);
  } catch (err) {
    request.log.error({ err }, "failed to process upload");
    return reply.status(400).send(badImage(err));
  }

  const key = buildImageKey(image.contentType);
  await putImage(key, image.body, image.contentType);

  return reply.status(201).send({ key, url: publicUrl(key) });
});

/** Internal, secret-gated server-to-server route: cache an external image (a
 * Roblox avatar) into our bucket and optionally delete a previously-stored copy
 * so it refreshes. Not for browser callers — protected by a shared secret. */
app.post("/v1/internal/images/ingest", { preHandler: requireInternalSecret }, async (request, reply) => {
  const body = (typeof request.body === "object" && request.body ? request.body : {}) as {
    url?: unknown;
    replaces?: unknown;
  };
  const sourceUrl = typeof body.url === "string" ? body.url : "";
  const replaces = typeof body.replaces === "string" ? body.replaces : null;

  if (!isAllowedIngestUrl(sourceUrl)) {
    return reply
      .status(400)
      .send({ error: { code: "validation_error", message: "Unsupported source URL" } });
  }

  let response: Response;
  try {
    // A redirect could leave the allowed hosts.
    response = await fetch(sourceUrl, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  } catch (err) {
    request.log.error({ err }, "failed to fetch source image");
    return reply.status(502).send({ error: { code: "fetch_failed", message: "Could not fetch the source image" } });
  }
  if (!response.ok) {
    return reply
      .status(502)
      .send({ error: { code: "fetch_failed", message: `Source responded ${response.status}` } });
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > env.maxUploadBytes) {
    return reply
      .status(413)
      .send({ error: { code: "payload_too_large", message: "Image exceeds the maximum size" } });
  }

  let image: Awaited<ReturnType<typeof normalizeOriginal>>;
  try {
    image = await normalizeOriginal(buffer);
  } catch (err) {
    request.log.error({ err }, "failed to process source image");
    return reply.status(400).send(badImage(err));
  }

  const key = buildImageKey(image.contentType, "avatars");
  await putImage(key, image.body, image.contentType);

  // Best-effort cleanup of the prior copy, but only when it's one of ours.
  if (replaces) {
    const oldKey = keyFromPublicUrl(replaces);
    if (oldKey && oldKey !== key) {
      try {
        await deleteImage(oldKey);
      } catch (err) {
        request.log.warn({ err, key: oldKey }, "failed to delete replaced image");
      }
    }
  }

  return reply.status(201).send({ key, url: publicUrl(key) });
});

/** Public image serving. `?size=` fetches a smaller WebP variant, generated on the first
 * request and cached in S3 thereafter. */
app.get("/*", async (request, reply) => {
  const key = (request.params as Record<string, string>)["*"];
  if (!isOriginalKey(key)) {
    return reply.status(404).send(notFound);
  }

  const variant = parseSize((request.query as Record<string, string> | undefined)?.size);

  // Variants are derived from raster originals; animated GIFs are served as-is.
  if (variant && !key.toLowerCase().endsWith(".gif")) {
    try {
      const output = await getOrCreateVariant(key, variant);
      if (output) {
        reply.header("content-type", "image/webp");
        reply.header("content-length", String(output.length));
        reply.header("cache-control", IMMUTABLE_CACHE);
        return reply.send(output);
      }
      const local = await localPlatformVariant(key, variant);
      if (local) {
        reply.header("content-type", "image/webp");
        reply.header("content-length", String(local.length));
        reply.header("cache-control", IMMUTABLE_CACHE);
        return reply.send(local);
      }
      // Original is missing — fall through to the 404 below.
    } catch (err) {
      // Object storage may be unavailable while a packaged fallback still exists.
      request.log.error({ err, key, size: variant.label }, "variant generation failed");
      const local = await localPlatformVariant(key, variant).catch(() => null);
      if (local) {
        reply.header("content-type", "image/webp");
        reply.header("content-length", String(local.length));
        reply.header("cache-control", IMMUTABLE_CACHE);
        return reply.send(local);
      }
    }
  }

  try {
    const object = await getObject(key);
    if (!object?.Body) {
      // System assets fall back to the packaged folder when the bucket copy is
      // missing (e.g. dev without a completed sync), so defaults always resolve.
      if (isPackagedAssetKey(key)) {
        const local = await readPlatformAssetFile(key);
        if (local) {
          reply.header("content-type", local.contentType);
          reply.header("content-length", String(local.body.length));
          reply.header("cache-control", IMMUTABLE_CACHE);
          return reply.send(local.body);
        }
      }
      return reply.status(404).send(notFound);
    }

    reply.header("content-type", object.ContentType ?? "application/octet-stream");
    if (object.ContentLength != null) {
      reply.header("content-length", String(object.ContentLength));
    }
    reply.header("cache-control", IMMUTABLE_CACHE);

    return reply.send(object.Body as Readable);
  } catch {
    if (isPackagedAssetKey(key)) {
      const local = await readPlatformAssetFile(key);
      if (local) {
        reply.header("content-type", local.contentType);
        reply.header("content-length", String(local.body.length));
        reply.header("cache-control", IMMUTABLE_CACHE);
        return reply.send(local.body);
      }
    }
    return reply.status(404).send(notFound);
  }
});

app.listen({
  host: "0.0.0.0",
  port: env.port
});

closeOnSignal(() => app.close());

// Copy the packaged system and branding assets into the bucket in the background.
// Deliberately not awaited so it never blocks or delays startup: until it finishes
// (or if object storage is down), GET /* serves system assets straight from the
// packaged folder via the fallback above.
void syncPlatformAssets(app.log).catch((err) => {
  app.log.warn({ err }, "platform asset sync failed");
});
