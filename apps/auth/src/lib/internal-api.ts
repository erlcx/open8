import type { FastifyRequest } from "fastify";

import { env } from "./env";

export interface AuthUser {
  id: string;
  name: string;
  image: string | null;
  imageSourceUrl: string | null;
}

export interface PlatformAccount {
  id: string;
  userId: string;
  displayName: string;
  email: string | null;
  robloxUserId: string | null;
  robloxUsername: string | null;
  discordUserId: string | null;
  discordUsername: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  id: string;
  userId: string;
  expiresAt: string;
}

function call(path: string, init?: RequestInit) {
  return fetch(`${env.apiServiceUrl}${path}`, {
    signal: AbortSignal.timeout(10_000),
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      "x-internal-secret": env.internalSecret,
      ...(init?.headers ?? {})
    }
  });
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await call(path, init);
  if (!response.ok) {
    throw new Error(`platform API ${path} failed with status ${response.status}`);
  }
  return (await response.json()) as T;
}

export async function getAuthUser(id: string): Promise<AuthUser | null> {
  const body = await json<{ user: AuthUser | null }>(
    `/internal/auth/users/${encodeURIComponent(id)}`
  );
  return body.user;
}

export async function createLogin(
  profile: {
    id: string;
    name: string;
    image: string | null;
    imageSourceUrl: string | null;
  },
  request: FastifyRequest
) {
  return json<{ user: AuthUser; account: PlatformAccount; session: AuthSession & { token: string } }>(
    "/internal/auth/login",
    {
      method: "POST",
      body: JSON.stringify({
        profile,
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"] ?? null
      })
    }
  );
}

export async function resolveToken(token: string) {
  const body = await json<{
    resolved: { user: AuthUser; account: PlatformAccount; session: AuthSession } | null;
  }>("/internal/auth/session", {
    method: "POST",
    body: JSON.stringify({ token })
  });
  return body.resolved;
}

export async function revokeToken(token: string) {
  await json("/internal/auth/logout", {
    method: "POST",
    body: JSON.stringify({ token })
  });
}

export async function writeAuthAudit(input: Record<string, unknown>) {
  await json("/internal/auth/audit", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

/** Someone else already linked this Discord account. */
export class DiscordAlreadyLinkedError extends Error {}

export async function updateDiscordLink(
  token: string,
  input: { discordUserId: string; discordUsername: string } | { disconnect: true }
) {
  const path = "/internal/auth/discord-link";
  const response = await call(path, {
    method: "POST",
    body: JSON.stringify({ token, ...input })
  });
  if (response.status === 409) throw new DiscordAlreadyLinkedError();
  if (!response.ok) throw new Error(`platform API ${path} failed with status ${response.status}`);
  return (await response.json()) as {
    accountId: string | null;
    /** The Discord account that is no longer linked, if there was one. */
    unlinkedDiscordUserId: string | null;
  };
}
