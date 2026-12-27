import type { FastifyBaseLogger } from "fastify";

import { env } from "./env";

export interface GuildRoleOption {
  id: string;
  name: string;
  color: number;
  position: number;
}

export interface GuildStatus {
  inGuild: boolean;
  guildName: string | null;
  canManageRoles: boolean;
  configured: boolean;
}

function botFetch(path: string, init?: RequestInit) {
  return fetch(`${env.botServiceUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-internal-secret": env.internalSecret,
      ...(init?.headers ?? {})
    }
  });
}

/**
 * Run a sync off the request path. Never throws; a Discord outage must never fail
 * a CMS write.
 */
function dispatchSync(log: FastifyBaseLogger, dispatch: () => Promise<unknown>): void {
  void dispatch().catch((err) => log.warn({ err }, "discord sync dispatch failed"));
}

/**
 * Best-effort, fire-and-forget reconcile of one member's Discord roles across all
 * the community's connected servers. The bot records per-member sync state + errors
 * for the UI.
 */
export function triggerMemberSync(membershipId: string, log: FastifyBaseLogger): void {
  dispatchSync(log, () =>
    botFetch("/internal/sync/member", {
      method: "POST",
      body: JSON.stringify({ membershipId })
    })
  );
}

/** Best-effort, fire-and-forget reconcile of every linked member in a community. */
export function triggerCommunitySync(log: FastifyBaseLogger): void {
  dispatchSync(log, () => botFetch("/internal/sync/community", { method: "POST", body: "{}" }));
}

export interface GuildChannelOption {
  id: string;
  name: string;
  parentName: string | null;
  position: number;
}

/** Fetch a guild's postable text channels (awaited — feeds the channel pickers). */
export async function fetchGuildChannels(guildId: string): Promise<GuildChannelOption[]> {
  const response = await botFetch(`/internal/guild/${guildId}/channels`);
  if (!response.ok) {
    throw new Error(`Bot channels lookup failed with status ${response.status}`);
  }
  const body = (await response.json()) as { channels: GuildChannelOption[] };
  return body.channels;
}

/** Fetch a guild's assignable roles (awaited — feeds the mapping pickers). */
export async function fetchGuildRoles(guildId: string): Promise<GuildRoleOption[]> {
  const response = await botFetch(`/internal/guild/${guildId}/roles`);
  if (!response.ok) {
    throw new Error(`Bot roles lookup failed with status ${response.status}`);
  }
  const body = (await response.json()) as { roles: GuildRoleOption[] };
  return body.roles;
}

/** Check whether the bot is in the guild and can manage roles (awaited). */
export async function fetchGuildStatus(guildId: string): Promise<GuildStatus> {
  const response = await botFetch(`/internal/guild/${guildId}/status`);
  if (!response.ok) {
    throw new Error(`Bot status lookup failed with status ${response.status}`);
  }
  return (await response.json()) as GuildStatus;
}
