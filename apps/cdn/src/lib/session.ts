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
      },
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    return null;
  }

  if (!response.ok) {
    return null;
  }

  return (await response.json()) as AuthSessionResponse;
}

/** Ask the platform API whether this person may store images. */
export async function canUpload(userId: string): Promise<boolean> {
  const response = await fetch(
    `${env.apiServiceUrl}/internal/auth/users/${encodeURIComponent(userId)}/can-upload`,
    {
      headers: { "x-internal-secret": env.internalSecret },
      signal: AbortSignal.timeout(10_000)
    }
  );
  if (!response.ok) throw new Error(`Upload check failed with status ${response.status}`);
  return ((await response.json()) as { allowed: boolean }).allowed;
}
