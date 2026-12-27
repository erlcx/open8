import type { FastifyRequest } from "fastify";

import { env } from "./env";

interface AuthSessionResponse {
  user: { id: string; name: string; email: string | null };
  session: { id: string; userId: string; expiresAt: string };
}

/**
 * Validate the caller's session against the auth service (same mechanism the
 * platform API uses). Returns the session, or null when unauthenticated.
 */
export async function resolveSession(request: FastifyRequest): Promise<AuthSessionResponse | null> {
  let response: Response;
  try {
    response = await fetch(`${env.authServiceUrl}/session`, {
      headers: {
        cookie: request.headers.cookie ?? "",
        authorization: request.headers.authorization ?? "",
        "x-forwarded-for": request.ip
      }
    });
  } catch {
    return null;
  }

  if (!response.ok) {
    return null;
  }

  return (await response.json()) as AuthSessionResponse;
}
