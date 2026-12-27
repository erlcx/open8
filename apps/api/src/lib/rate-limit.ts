import type { FastifyReply, FastifyRequest } from "fastify";
import { createLimiter } from "@open8/service-config/server";

import { rateLimited } from "./errors";

export interface RateLimitOptions {
  windowMs: number;
  max: number;
}

export function createRateLimit(options: RateLimitOptions) {
  const allowed = createLimiter(options.windowMs, options.max);
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!allowed(`${request.ip}:${request.method}:${request.routeOptions.url}`)) {
      throw rateLimited("Rate limit exceeded. Try again later.");
    }
  };
}

export const authSensitiveRateLimit = createRateLimit({ windowMs: 60_000, max: 30 });

export const writeHeavyRateLimit = createRateLimit({ windowMs: 60_000, max: 120 });
