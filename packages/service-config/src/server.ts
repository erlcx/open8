import { siteOrigins } from "./index";

/**
 * Whether a page on some other site is behind a request that changes something. Cookies
 * also travel with requests from sibling subdomains. Browsers always name the origin on
 * writes; other services and the desktop app don't send one.
 */
export function isWriteFromAnotherSite(request: {
  method: string;
  headers: { origin?: string };
}): boolean {
  const { origin } = request.headers;
  return (
    !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
    origin !== undefined &&
    !siteOrigins.includes(origin)
  );
}

/** Allow `max` calls per key in each window. Returns whether this one is allowed. */
export function createLimiter(windowMs: number, max: number): (key: string) => boolean {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    for (const [key, bucket] of buckets) if (bucket.resetAt <= Date.now()) buckets.delete(key);
  }, windowMs).unref();

  return (key) => {
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= Date.now()) {
      buckets.set(key, { count: 1, resetAt: Date.now() + windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= max;
  };
}

/** Docker kills the container after 10 seconds. */
const SHUTDOWN_MS = 8_000;

/** Finish the requests in flight before exiting. */
export function closeOnSignal(close: () => PromiseLike<unknown>): void {
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      setTimeout(() => process.exit(), SHUTDOWN_MS).unref();
      close().then(
        () => process.exit(),
        () => process.exit(1)
      );
    });
  }
}
