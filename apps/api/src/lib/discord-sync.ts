import type { DiscordSyncPreviewServer } from "@open8/types";
import type { FastifyBaseLogger } from "fastify";

import { env } from "./env";
import { blocked } from "./errors";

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

/**
 * The mappings that take effect. A new one waits until staff have seen what it changes and
 * confirmed the sync, because members who only hold the role in Discord would lose it.
 */
export function appliedMappingIds(connection: { settings: Record<string, unknown> }): string[] {
  const ids = connection.settings.appliedMappingIds;
  return Array.isArray(ids) ? ids : [];
}

function botFetch(path: string, init?: RequestInit) {
  return fetch(`${env.botServiceUrl}${path}`, {
    signal: AbortSignal.timeout(10_000),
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
      body: JSON.stringify({ membershipId }),
      // Discord's rate limits can make it wait.
      signal: AbortSignal.timeout(60_000)
    })
  );
}

/** Work out what a community-wide sync would change, without changing anything. */
export async function previewCommunitySync(): Promise<DiscordSyncPreviewServer[]> {
  const response = await botFetch("/internal/sync/community/preview", {
    method: "POST",
    body: "{}",
    signal: AbortSignal.timeout(60_000)
  }).catch(() => null);
  if (!response?.ok) throw botProblem(response);
  return ((await response.json()) as { servers: DiscordSyncPreviewServer[] }).servers;
}

/** Have the bot sync every linked member. It carries on after this returns. */
export async function startCommunitySync(): Promise<void> {
  const response = await botFetch("/internal/sync/community", {
    method: "POST",
    body: "{}"
  }).catch(() => null);
  if (!response?.ok) throw botProblem(response);
}

/** Best-effort sync of every linked member, after a change that touches many of them. */
export function triggerCommunitySync(log: FastifyBaseLogger): void {
  dispatchSync(log, startCommunitySync);
}

function botProblem(response: Response | null) {
  return blocked(
    response?.status === 503
      ? "The Discord bot isn't set up yet. The Connections page says what's missing."
      : "The Discord bot isn't answering. Try again in a moment."
  );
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
