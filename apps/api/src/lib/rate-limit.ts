import type { FastifyReply, FastifyRequest } from "fastify";

import { rateLimited } from "./errors";

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
}

const buckets = new Map<string, Bucket>();

export function createRateLimit(options: RateLimitOptions) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const now = Date.now();
    const key = `${options.keyPrefix}:${request.ip}:${request.method}:${request.routeOptions.url}`;
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return;
    }

    bucket.count += 1;

    if (bucket.count > options.max) {
      throw rateLimited("Rate limit exceeded. Try again later.");
    }
  };
}

export const authSensitiveRateLimit = createRateLimit({
  keyPrefix: "auth-sensitive",
  windowMs: 60_000,
  max: 30
});

export const writeHeavyRateLimit = createRateLimit({
  keyPrefix: "write-heavy",
  windowMs: 60_000,
  max: 120
});
