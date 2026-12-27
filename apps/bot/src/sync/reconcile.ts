import type { DiscordSyncStatus } from "@openten8/types";

import {
  addGuildMemberRole,
  DiscordNotConfiguredError,
  getGuildMember,
  removeGuildMemberRole,
  setGuildMemberNickname
} from "../discord/rest";
import { env } from "../lib/env";

export interface MemberSyncResult {
  membershipId: string;
  connectionId: string | null;
  guildName?: string | null;
  status: DiscordSyncStatus;
  detail?: string;
  error?: string;
}

interface Mapping {
  subjectType: "rank" | "department";
  subjectId: string;
  direction: "exact" | "above" | "below";
  discordRoleId: string;
}

interface Connection {
  id: string;
  guildId: string;
  guildName: string | null;
  settings: Record<string, unknown>;
  mappings: Mapping[];
}

interface SyncPlan {
  member: {
    status: string;
    displayName: string | null;
    robloxUsername: string | null;
    discordUserId: string | null;
  } | null;
  subjects: {
    ranks: Array<{ rankId: string; departmentId: string | null; position: number }>;
    departmentIds: string[];
  };
  communityRanks: Array<{ id: string; departmentId: string | null; position: number }>;
  connections: Connection[];
}

function apiCall<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  return fetch(`${env.apiServiceUrl}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-secret": env.internalSecret
    },
    body: JSON.stringify(body)
  }).then(async (response) => {
    if (!response.ok) throw new Error(`platform API ${path} failed with status ${response.status}`);
    return (await response.json()) as T;
  });
}

function desiredRoles(plan: SyncPlan, connection: Connection): Set<string> {
  const desired = new Set<string>();
  if (plan.member?.status !== "active") return desired;
  const rankIds = new Set(plan.subjects.ranks.map((rank) => rank.rankId));
  const departmentIds = new Set(plan.subjects.departmentIds);
  const positions = new Map(
    plan.subjects.ranks.map((rank) => [rank.departmentId ?? "__community__", rank.position])
  );
  const ranks = new Map(plan.communityRanks.map((rank) => [rank.id, rank]));

  for (const mapping of connection.mappings) {
    if (mapping.subjectType === "department") {
      if (departmentIds.has(mapping.subjectId)) desired.add(mapping.discordRoleId);
      continue;
    }
    if (mapping.direction === "exact") {
      if (rankIds.has(mapping.subjectId)) desired.add(mapping.discordRoleId);
      continue;
    }
    const reference = ranks.get(mapping.subjectId);
    if (!reference) continue;
    const position = positions.get(reference.departmentId ?? "__community__");
    if (position === undefined) continue;
    if (
      (mapping.direction === "above" && position <= reference.position) ||
      (mapping.direction === "below" && position >= reference.position)
    ) {
      desired.add(mapping.discordRoleId);
    }
  }
  return desired;
}

async function report(
  connection: Connection,
  membershipId: string,
  result: {
    status: DiscordSyncStatus;
    detail?: string;
    error?: string;
    syncedRoleIds?: string[];
  }
) {
  await apiCall("/internal/discord-sync/result", {
    connectionId: connection.id,
    membershipId,
    ...result
  });
}

async function reconcileConnection(
  plan: SyncPlan,
  connection: Connection,
  membershipId: string
): Promise<MemberSyncResult> {
  const base = { membershipId, connectionId: connection.id, guildName: connection.guildName };
  const member = plan.member;
  if (!member?.discordUserId) {
    const result = { status: "skipped" as const, detail: "Discord not linked" };
    await report(connection, membershipId, result);
    return { ...base, ...result };
  }

  const desired = desiredRoles(plan, connection);
  const managed = new Set(connection.mappings.map((mapping) => mapping.discordRoleId));
  let guildMember;
  try {
    guildMember = await getGuildMember(connection.guildId, member.discordUserId);
  } catch (err) {
    const error = errorMessage(err);
    await report(connection, membershipId, { status: "error", error });
    return { ...base, status: "error", error };
  }
  if (!guildMember) {
    const result = { status: "skipped" as const, detail: "Member is not in this Discord server" };
    await report(connection, membershipId, result);
    return { ...base, ...result };
  }

  const current = new Set(guildMember.roles);
  const toAdd = [...desired].filter((id) => !current.has(id));
  const toRemove = [...current].filter((id) => managed.has(id) && !desired.has(id));
  const errors: string[] = [];
  for (const roleId of toAdd) {
    try {
      await addGuildMemberRole(connection.guildId, member.discordUserId, roleId);
    } catch (err) {
      errors.push(`add ${roleId}: ${errorMessage(err)}`);
    }
  }
  for (const roleId of toRemove) {
    try {
      await removeGuildMemberRole(connection.guildId, member.discordUserId, roleId);
    } catch (err) {
      errors.push(`remove ${roleId}: ${errorMessage(err)}`);
    }
  }
  if (connection.settings?.nicknameSync === true && member.status === "active") {
    const nickname = member.displayName ?? member.robloxUsername;
    if (nickname) {
      try {
        await setGuildMemberNickname(connection.guildId, member.discordUserId, nickname);
      } catch (err) {
        errors.push(`nickname: ${errorMessage(err)}`);
      }
    }
  }

  const syncedRoleIds = [...desired];
  if (errors.length) {
    const error = errors.join("; ");
    await report(connection, membershipId, { status: "error", error, syncedRoleIds });
    return { ...base, status: "error", error };
  }
  const detail = `+${toAdd.length} / -${toRemove.length} roles`;
  await report(connection, membershipId, { status: "ok", detail, syncedRoleIds });
  return { ...base, status: "ok", detail };
}

export async function reconcileMember(membershipId: string): Promise<MemberSyncResult[]> {
  const plan = await apiCall<SyncPlan>("/internal/discord-sync/member-plan", {
    membershipId
  });
  if (!plan.connections.length) {
    return [{ membershipId, connectionId: null, status: "skipped", detail: "No Discord connection" }];
  }
  if (!plan.member) {
    return [{ membershipId, connectionId: null, status: "skipped", detail: "Member not found" }];
  }
  return Promise.all(
    plan.connections.map((connection) => reconcileConnection(plan, connection, membershipId))
  );
}

export async function reconcileCommunity(): Promise<MemberSyncResult[]> {
  const { membershipIds } = await apiCall<{ membershipIds: string[] }>(
    "/internal/discord-sync/community-members"
  );
  const results: MemberSyncResult[] = [];
  for (const membershipId of membershipIds) {
    results.push(...(await reconcileMember(membershipId)));
  }
  await apiCall("/internal/discord-sync/community-result", {
    status: results.some((result) => result.status === "error") ? "error" : "ok",
    detail: `Resynced ${membershipIds.length} linked members`
  });
  return results;
}

export async function reconcileAccount(accountId: string): Promise<MemberSyncResult[]> {
  const { membershipId } = await apiCall<{ membershipId: string | null }>(
    "/internal/discord-sync/account-membership",
    { accountId }
  );
  return membershipId ? reconcileMember(membershipId) : [];
}

function errorMessage(err: unknown): string {
  if (err instanceof DiscordNotConfiguredError) return "Discord bot is not configured";
  if (err && typeof err === "object" && "message" in err) return String(err.message);
  return String(err);
}
