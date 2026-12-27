import { PermissionFlagsBits, REST, Routes } from "discord.js";

import { discordConfigured, env } from "../lib/env";

/** Minimal shapes of the Discord API objects we read (avoids a discord-api-types dep). */
export interface DiscordRole {
  id: string;
  name: string;
  position: number;
  color: number;
  managed: boolean;
  permissions: string;
}

interface DiscordGuild {
  id: string;
  name: string;
}

export interface DiscordMember {
  user?: { id: string };
  nick: string | null;
  roles: string[];
}

export interface DiscordChannel {
  id: string;
  name: string;
  /** 0 = text, 4 = category, 5 = announcement (the ones we care about). */
  type: number;
  position: number;
  parent_id: string | null;
}

/** A fully composed message the API asks us to relay (embeds/buttons included). */
export interface OutboundMessagePayload {
  content?: string;
  embeds?: unknown[];
  components?: unknown[];
  /** camelCase from the API; translated to Discord's `allowed_mentions`. */
  allowedMentions?: { parse?: string[]; roles?: string[] };
}

/** A Discord operation failed because the bot has no token configured. */
export class DiscordNotConfiguredError extends Error {
  constructor() {
    super("Discord bot is not configured");
    this.name = "DiscordNotConfiguredError";
  }
}

let restClient: REST | null = null;

function rest(): REST {
  if (!discordConfigured) {
    throw new DiscordNotConfiguredError();
  }
  if (!restClient) {
    restClient = new REST({ version: "10" }).setToken(env.discordBotToken);
  }
  return restClient;
}

/** A bot's user id is its application (client) id. */
export function botUserId(): string {
  return env.discordClientId;
}

export async function getGuild(guildId: string): Promise<DiscordGuild> {
  return (await rest().get(Routes.guild(guildId))) as DiscordGuild;
}

export async function getGuildRoles(guildId: string): Promise<DiscordRole[]> {
  return (await rest().get(Routes.guildRoles(guildId))) as DiscordRole[];
}

export async function getGuildMember(
  guildId: string,
  userId: string
): Promise<DiscordMember | null> {
  try {
    return (await rest().get(Routes.guildMember(guildId, userId))) as DiscordMember;
  } catch (err) {
    // 404 = the user isn't in the guild; treat as "no member" rather than an error.
    if (isDiscordStatus(err, 404)) {
      return null;
    }
    throw err;
  }
}

const MEMBERS_PER_PAGE = 1000;

/** Everyone in the guild. Needs the Server Members intent. */
export async function getGuildMembers(guildId: string): Promise<Map<string, DiscordMember>> {
  const members = new Map<string, DiscordMember>();
  let after = "0";
  for (;;) {
    const page = (await rest().get(Routes.guildMembers(guildId), {
      query: new URLSearchParams({ limit: String(MEMBERS_PER_PAGE), after })
    })) as (DiscordMember & { user: { id: string } })[];
    for (const member of page) members.set(member.user.id, member);
    if (page.length < MEMBERS_PER_PAGE) return members;
    after = page[page.length - 1].user.id;
  }
}

export async function addGuildMemberRole(
  guildId: string,
  userId: string,
  roleId: string
): Promise<void> {
  await rest().put(Routes.guildMemberRole(guildId, userId, roleId), {
    reason: "Open8 role sync"
  });
}

export async function removeGuildMemberRole(
  guildId: string,
  userId: string,
  roleId: string
): Promise<void> {
  await rest().delete(Routes.guildMemberRole(guildId, userId, roleId), {
    reason: "Open8 role sync"
  });
}

export async function getGuildChannels(guildId: string): Promise<DiscordChannel[]> {
  return (await rest().get(Routes.guildChannels(guildId))) as DiscordChannel[];
}

export async function createChannelMessage(
  channelId: string,
  payload: OutboundMessagePayload
): Promise<void> {
  await rest().post(Routes.channelMessages(channelId), {
    body: {
      content: payload.content,
      embeds: payload.embeds,
      components: payload.components,
      allowed_mentions: payload.allowedMentions ?? { parse: [] }
    }
  });
}

/** The channel for direct messages with someone. Discord returns the same one every time. */
export async function openDirectMessage(userId: string): Promise<string> {
  const channel = (await rest().post(Routes.userChannels(), {
    body: { recipient_id: userId }
  })) as { id: string };
  return channel.id;
}

export async function setGuildMemberNickname(
  guildId: string,
  userId: string,
  nick: string | null
): Promise<void> {
  await rest().patch(Routes.guildMember(guildId, userId), {
    body: { nick },
    reason: "Open8 nickname sync"
  });
}

/**
 * Whether the bot can manage roles in the guild: it must be a member and one of
 * its roles must grant Administrator or Manage Roles. Returns `false` (rather than
 * throwing) when the bot isn't in the guild.
 */
export async function botCanManageRoles(guildId: string): Promise<boolean> {
  const [member, roles] = await Promise.all([
    getGuildMember(guildId, botUserId()),
    getGuildRoles(guildId)
  ]);
  if (!member) {
    return false;
  }
  const byId = new Map(roles.map((role) => [role.id, role]));
  let permissions = 0n;
  for (const roleId of member.roles) {
    const role = byId.get(roleId);
    if (role) {
      permissions |= BigInt(role.permissions);
    }
  }
  const adminOrManageRoles = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageRoles;
  return (permissions & adminOrManageRoles) !== 0n;
}

/** True when an error from discord.js REST carries the given HTTP status. */
export function isDiscordStatus(err: unknown, status: number): boolean {
  return Boolean(err) && typeof err === "object" && (err as { status?: number }).status === status;
}
