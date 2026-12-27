import type { FastifyReply, FastifyRequest } from "fastify";
import { createLimiter } from "@open8/service-config/server";

function createRateLimit(max: number) {
  const allowed = createLimiter(60_000, max);
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!allowed(`${request.ip}:${request.method}:${request.routeOptions.url}`)) {
      return reply.status(429).send({
        error: {
          code: "rate_limited",
          message: "Rate limit exceeded. Try again later."
        }
      });
    }
  };
}

export const authRateLimit = createRateLimit(30);
export const sessionRateLimit = createRateLimit(600);
