import { ensurePlatformAccountForAuthUser } from "@open8/db";
import type { FastifyRequest } from "fastify";

import { env } from "./env";
import { serviceUnavailable, unauthorized } from "./errors";

interface AuthSessionResponse {
  user: {
    id: string;
    name: string;
    email: string | null;
    image?: string | null;
  };
  session: {
    id: string;
    userId: string;
    expiresAt: string;
  };
}

export interface RequestContext {
  authUser: AuthSessionResponse["user"];
  session: AuthSessionResponse["session"];
  account: Awaited<ReturnType<typeof ensurePlatformAccountForAuthUser>>;
  /**
   * "View as role" preview: the rank id the caller is previewing as (from the
   * `x-open8-view-as` header), honored only for eligible owners/admins in
   * {@link getCommunityAccess}. `isMutating` is true for non-GET requests and is
   * used to keep preview read-only.
   */
  viewAsRankId?: string;
  isMutating: boolean;
}

/**
 * The slice of {@link RequestContext} the access resolver needs. Server-to-server
 * callers (the Discord bot's internal routes) construct one directly from a
 * resolved platform account — there is no HTTP session behind it.
 */
export type ActorContext = Pick<RequestContext, "account" | "viewAsRankId" | "isMutating">;

/** HTTP methods that don't change state — preview stays read-only for the rest. */
const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function readViewAsRankId(request: FastifyRequest) {
  const raw = request.headers["x-open8-view-as"];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value ? value : undefined;
}

declare module "fastify" {
  interface FastifyRequest {
    context?: RequestContext;
  }
}

export async function requireRequestContext(request: FastifyRequest) {
  if (request.context) {
    return request.context;
  }

  const session = await resolveSession(request);
  const account = await ensurePlatformAccountForAuthUser(session.user);

  request.context = {
    authUser: session.user,
    session: session.session,
    account,
    viewAsRankId: readViewAsRankId(request),
    isMutating: !READ_ONLY_METHODS.has(request.method)
  };

  return request.context;
}

/** Ask who the caller is again, for a socket that may have outlived their sign-in. */
export function renewRequestContext(request: FastifyRequest) {
  request.context = undefined;
  return requireRequestContext(request);
}

async function resolveSession(request: FastifyRequest) {
  const response = await fetch(`${env.authServiceUrl}/session`, {
    headers: {
      cookie: request.headers.cookie ?? "",
      authorization: request.headers.authorization ?? "",
      "x-forwarded-for": request.ip
    },
    signal: AbortSignal.timeout(10_000)
  }).catch(() => null);

  if (response?.status === 401) {
    throw unauthorized();
  }

  if (!response?.ok) {
    throw serviceUnavailable("Couldn't check your sign-in. Try again in a moment.");
  }

  return (await response.json()) as AuthSessionResponse;
}
