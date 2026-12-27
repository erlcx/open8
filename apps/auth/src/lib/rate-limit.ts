import type { FastifyReply, FastifyRequest } from "fastify";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function createRateLimit(windowMs: number, max: number) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const now = Date.now();
    const key = `${request.ip}:${request.method}:${request.routeOptions.url}`;
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }

    bucket.count += 1;

    if (bucket.count > max) {
      return reply.status(429).send({
        error: {
          code: "rate_limited",
          message: "Rate limit exceeded. Try again later."
        }
      });
    }
  };
}

export const authRateLimit = createRateLimit(60_000, 30);
export const sessionRateLimit = createRateLimit(60_000, 600);
