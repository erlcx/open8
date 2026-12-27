import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandOutput
} from "@aws-sdk/client-s3";

import { env } from "./env";
import { resizeToWebp, variantLabels, type SizeVariant } from "./images";

const client = new S3Client({
  endpoint: env.s3.endpoint,
  region: env.s3.region,
  credentials: {
    accessKeyId: env.s3.accessKeyId,
    secretAccessKey: env.s3.secretAccessKey
  },
  forcePathStyle: env.s3.forcePathStyle
});

const EXTENSION_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
};

const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

/** Where originals live. Anything else, like the variants stored next to them, isn't served by key. */
const ORIGINAL_KEY = /^(uploads|avatars|system|branding)(\/\w[\w.-]*)+$/;

export function isOriginalKey(key: string): boolean {
  return ORIGINAL_KEY.test(key);
}

/** Generate a collision-free, date-partitioned object key for an upload. */
export function buildImageKey(contentType: string, prefix = "uploads") {
  return `${prefix}/${new Date().getUTCFullYear()}/${randomUUID()}.${EXTENSION_BY_TYPE[contentType]}`;
}

export async function putImage(key: string, body: Buffer, contentType: string) {
  await client.send(
    new PutObjectCommand({
      Bucket: env.s3.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: IMMUTABLE_CACHE
    })
  );
}

/** Delete an image and every size made from it. */
export async function deleteImage(key: string) {
  const keys = [key, ...variantLabels.map((label) => variantKey(key, label))];
  await Promise.all(
    keys.map((Key) => client.send(new DeleteObjectCommand({ Bucket: env.s3.bucket, Key })))
  );
}

/** Store an object with custom metadata (used to stamp system assets with their
 * manifest content hash so re-syncs can detect changes without a version bump). */
export async function putObjectWithMeta(
  key: string,
  body: Buffer,
  contentType: string,
  metadata: Record<string, string>
) {
  await client.send(
    new PutObjectCommand({
      Bucket: env.s3.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: IMMUTABLE_CACHE,
      Metadata: metadata
    })
  );
}

/** Why images can't be stored right now, or null when they can. */
export async function storageProblem(): Promise<string | null> {
  try {
    await client.send(new HeadBucketCommand({ Bucket: env.s3.bucket }), {
      abortSignal: AbortSignal.timeout(4_000)
    });
    return null;
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return "The bucket named in S3_BUCKET doesn't exist.";
    if (status === 401 || status === 403) {
      return "The storage server rejected S3_ACCESS_KEY or S3_SECRET_KEY.";
    }
    if (status) return `S3_ENDPOINT answered with status ${status}.`;
    return "Nothing answers at S3_ENDPOINT, so images can't be uploaded.";
  }
}

/** Read an object's user metadata without downloading its body, or null when it
 * does not exist. */
export async function headObjectMeta(key: string): Promise<Record<string, string> | null> {
  try {
    const out = await client.send(new HeadObjectCommand({ Bucket: env.s3.bucket, Key: key }));
    return out.Metadata ?? {};
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** The site serves this service under /images. Links leave the site's address out, so
 * they keep working when it changes. */
const PUBLIC_PATH = "/images/";

/** Resolve one of our public image URLs back to its storage key, or null when
 * the URL isn't served by this CDN (so callers never delete foreign objects). */
export function keyFromPublicUrl(url: string): string | null {
  if (!url.startsWith(PUBLIC_PATH)) return null;
  const key = url.slice(PUBLIC_PATH.length).split("?")[0];
  return key.length > 0 ? key : null;
}

function isNotFound(err: unknown) {
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e?.name === "NoSuchKey" ||
    e?.name === "NotFound" ||
    e?.Code === "NoSuchKey" ||
    e?.$metadata?.httpStatusCode === 404
  );
}

/** Fetch an object, or null when it does not exist. */
export async function getObject(key: string): Promise<GetObjectCommandOutput | null> {
  try {
    return await client.send(new GetObjectCommand({ Bucket: env.s3.bucket, Key: key }));
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

async function streamToBuffer(body: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of body) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Derive a variant's storage key from the original key and a size label. */
function variantKey(originalKey: string, label: string) {
  return `_variants/${label}/${originalKey}.webp`;
}

// Dedupe concurrent generation of the same variant so a thundering herd of
// cache-misses does the work once. Set synchronously to win the race.
const inflight = new Map<string, Promise<Buffer | null>>();

/**
 * Return a cached WebP variant, generating and persisting it on a cache-miss.
 * Resolves to null when the original does not exist, so the caller can 404.
 */
export function getOrCreateVariant(originalKey: string, variant: SizeVariant): Promise<Buffer | null> {
  const key = variantKey(originalKey, variant.label);

  const existing = inflight.get(key);
  if (existing) return existing;

  const task = (async () => {
    const cached = await getObject(key);
    if (cached?.Body) return streamToBuffer(cached.Body as Readable);

    const original = await getObject(originalKey);
    if (!original?.Body) return null;

    const source = await streamToBuffer(original.Body as Readable);
    const output = await resizeToWebp(source, variant);

    await client.send(
      new PutObjectCommand({
        Bucket: env.s3.bucket,
        Key: key,
        Body: output,
        ContentType: "image/webp",
        CacheControl: IMMUTABLE_CACHE
      })
    );

    return output;
  })();

  inflight.set(
    key,
    task.finally(() => inflight.delete(key))
  );
  return inflight.get(key)!;
}

export function publicUrl(key: string) {
  return `${PUBLIC_PATH}${key}`;
}
