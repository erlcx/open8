import type { FastifyRequest } from "fastify";

import { env } from "./env";
import { parseCookies } from "./cookies";
import { resolveToken } from "./internal-api";

/**
 * Resolve the caller's session through the platform API, the sole DB owner.
 * Returns the session, user and token, or null when missing/expired. Shared by the auth
 * routes and the Discord account-link routes.
 */
export async function resolveSession(request: FastifyRequest) {
  const token = parseCookies(request.headers.cookie).get(env.sessionCookieName);
  if (!token) {
    return null;
  }

  const resolved = await resolveToken(token);
  return resolved && { ...resolved, token };
}
