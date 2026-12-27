import type { FastifyRequest } from "fastify";

import { env, REQUEST_TIMEOUT_MS } from "./env";
import { unauthorized } from "./errors";

interface AuthSessionResponse {
  user: {
    id: string;
    name: string;
    email: string | null;
    image?: string | null;
  };
  account: PlatformAccount;
}

interface PlatformAccount {
  id: string;
  userId: string;
  displayName: string;
  email: string | null;
  robloxUserId: string | null;
  robloxUsername: string | null;
  discordUserId: string | null;
  discordUsername: string | null;
}

export interface RequestContext {
  authUser: AuthSessionResponse["user"];
  account: PlatformAccount;
}

declare module "fastify" {
  interface FastifyRequest {
    context?: RequestContext;
  }
}

/**
 * Resolve the caller through the platform API, which owns both session validation
 * and account persistence. The integrations service never needs database access.
 */
export async function requireRequestContext(request: FastifyRequest) {
  if (request.context) {
    return request.context;
  }

  const session = await resolveSession(request);

  request.context = {
    authUser: session.user,
    account: session.account
  };

  return request.context;
}

async function resolveSession(request: FastifyRequest) {
  const response = await fetch(`${env.apiServiceUrl}/v1/me`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      cookie: request.headers.cookie ?? "",
      authorization: request.headers.authorization ?? "",
      "x-forwarded-for": request.ip
    }
  });

  if (response.status === 401) {
    throw unauthorized();
  }

  if (!response.ok) {
    throw unauthorized("Unable to verify the current session");
  }

  const payload = (await response.json()) as {
    user: AuthSessionResponse["user"];
    account: PlatformAccount;
  };
  return payload;
}
