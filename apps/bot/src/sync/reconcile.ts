import type { DiscordSyncPreviewServer, DiscordSyncStatus } from "@open8/types";
import type { FastifyBaseLogger } from "fastify";

import {
  addGuildMemberRole,
  DiscordNotConfiguredError,
  getGuildMember,
  getGuildMembers,
  getGuildRoles,
  removeGuildMemberRole,
  setGuildMemberNickname,
  type DiscordMember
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
  id: string;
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

interface PlanMember {
  membershipId: string;
  status: string;
  displayName: string | null;
  robloxUsername: string | null;
  discordUserId: string | null;
  ranks: Array<{ rankId: string; departmentId: string | null; position: number }>;
  departmentIds: string[];
  /** The roles the last sync gave them, by connection. */
  syncedRoleIds: Record<string, string[]>;
}

interface SyncPlan {
  members: PlanMember[];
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
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000)
  }).then(async (response) => {
    if (!response.ok) throw new Error(`platform API ${path} failed with status ${response.status}`);
    return (await response.json()) as T;
  });
}

const memberPlan = (membershipId: string) =>
  apiCall<SyncPlan>("/internal/discord-sync/member-plan", { membershipId });

function desiredRoles(plan: SyncPlan, member: PlanMember, connection: Connection): Set<string> {
  const desired = new Set<string>();
  if (member.status !== "active") return desired;
  const rankIds = new Set(member.ranks.map((rank) => rank.rankId));
  const departmentIds = new Set(member.departmentIds);
  const positions = new Map(
    member.ranks.map((rank) => [rank.departmentId ?? "__community__", rank.position])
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

/** Discord refuses longer nicknames. */
const MAX_NICKNAME = 32;

/** What a sync changes for one member in one server. The preview shows exactly this. */
function changesFor(
  plan: SyncPlan,
  member: PlanMember,
  connection: Connection,
  guildMember: DiscordMember
) {
  const desired = desiredRoles(plan, member, connection);
  // Roles we gave count too, or deleting a mapping would leave them behind.
  const managed = new Set([
    ...connection.mappings.map((mapping) => mapping.discordRoleId),
    ...(member.syncedRoleIds[connection.id] ?? [])
  ]);
  const current = new Set(guildMember.roles);
  const name =
    connection.settings.nicknameSync === true && member.status === "active"
      ? (member.displayName ?? member.robloxUsername)?.slice(0, MAX_NICKNAME)
      : null;
  return {
    desired,
    toAdd: [...desired].filter((id) => !current.has(id)),
    toRemove: [...current].filter((id) => managed.has(id) && !desired.has(id)),
    nickname: name && name !== guildMember.nick ? name : null
  };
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
  member: PlanMember,
  connection: Connection
): Promise<MemberSyncResult> {
  const { membershipId, discordUserId } = member;
  const base = { membershipId, connectionId: connection.id, guildName: connection.guildName };
  if (!discordUserId) {
    const result = { status: "skipped" as const, detail: "Discord not linked" };
    await report(connection, membershipId, { ...result, syncedRoleIds: [] });
    return { ...base, ...result };
  }

  let guildMember;
  try {
    guildMember = await getGuildMember(connection.guildId, discordUserId);
  } catch (err) {
    const error = errorMessage(err);
    await report(connection, membershipId, { status: "error", error });
    return { ...base, status: "error", error };
  }
  if (!guildMember) {
    const result = { status: "skipped" as const, detail: "Member is not in this Discord server" };
    await report(connection, membershipId, { ...result, syncedRoleIds: [] });
    return { ...base, ...result };
  }

  const { desired, toAdd, toRemove, nickname } = changesFor(plan, member, connection, guildMember);
  const synced = new Set(desired);
  const errors: string[] = [];
  for (const roleId of toAdd) {
    try {
      await addGuildMemberRole(connection.guildId, discordUserId, roleId);
    } catch (err) {
      synced.delete(roleId);
      errors.push(`add ${roleId}: ${errorMessage(err)}`);
    }
  }
  for (const roleId of toRemove) {
    try {
      await removeGuildMemberRole(connection.guildId, discordUserId, roleId);
    } catch (err) {
      // One we gave is still ours to take back next time.
      if (member.syncedRoleIds[connection.id]?.includes(roleId)) synced.add(roleId);
      errors.push(`remove ${roleId}: ${errorMessage(err)}`);
    }
  }
  if (nickname) {
    try {
      await setGuildMemberNickname(connection.guildId, discordUserId, nickname);
    } catch (err) {
      errors.push(`nickname: ${errorMessage(err)}`);
    }
  }

  const syncedRoleIds = [...synced];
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
  const plan = await memberPlan(membershipId);
  const [member] = plan.members;
  if (!plan.connections.length) {
    return [{ membershipId, connectionId: null, status: "skipped", detail: "No Discord connection" }];
  }
  if (!member) {
    return [{ membershipId, connectionId: null, status: "skipped", detail: "Member not found" }];
  }
  return Promise.all(
    plan.connections.map((connection) => reconcileConnection(plan, member, connection))
  );
}

/** Work out what {@link reconcileCommunity} would change, including mappings not in effect yet. */
export async function previewCommunity(): Promise<DiscordSyncPreviewServer[]> {
  const plan = await apiCall<SyncPlan>("/internal/discord-sync/preview-plan");
  return Promise.all(plan.connections.map((connection) => previewConnection(plan, connection)));
}

async function previewConnection(
  plan: SyncPlan,
  connection: Connection
): Promise<DiscordSyncPreviewServer> {
  const server = { connectionId: connection.id, guildName: connection.guildName };
  try {
    const [guildMembers, guildRoles] = await Promise.all([
      getGuildMembers(connection.guildId),
      getGuildRoles(connection.guildId)
    ]);
    const roleNames = new Map(guildRoles.map((role) => [role.id, role.name]));
    const roles = new Map<string, DiscordSyncPreviewServer["roles"][number]>();
    const changeOf = (id: string) => {
      const change = roles.get(id) ?? { id, name: roleNames.get(id) ?? id, gains: [], loses: [] };
      roles.set(id, change);
      return change;
    };
    const renames: string[] = [];

    for (const member of plan.members) {
      const guildMember = member.discordUserId && guildMembers.get(member.discordUserId);
      if (!guildMember) continue;
      const name = member.displayName ?? member.robloxUsername ?? "Unnamed member";
      const { toAdd, toRemove, nickname } = changesFor(plan, member, connection, guildMember);
      for (const id of toAdd) changeOf(id).gains.push(name);
      for (const id of toRemove) changeOf(id).loses.push(name);
      if (nickname) renames.push(name);
    }
    return {
      ...server,
      mappingIds: connection.mappings.map((mapping) => mapping.id),
      roles: [...roles.values()],
      renames,
      error: null
    };
  } catch (err) {
    return { ...server, mappingIds: [], roles: [], renames: [], error: errorMessage(err) };
  }
}

let running = false;
let runAgain = false;

/** Sync everyone in the background. Asked again meanwhile, it goes round once more. */
export function startCommunitySync(log: FastifyBaseLogger): void {
  if (running) {
    runAgain = true;
    return;
  }
  running = true;
  void (async () => {
    do {
      runAgain = false;
      await reconcileCommunity().catch((err) => log.error({ err }, "community sync failed"));
    } while (runAgain);
    running = false;
  })();
}

export async function reconcileCommunity(): Promise<MemberSyncResult[]> {
  const { membershipIds } = await apiCall<{ membershipIds: string[] }>(
    "/internal/discord-sync/community-members"
  );
  const results: MemberSyncResult[] = [];
  for (const membershipId of membershipIds) {
    try {
      results.push(...(await reconcileMember(membershipId)));
    } catch (err) {
      results.push({ membershipId, connectionId: null, status: "error", error: errorMessage(err) });
    }
  }

  const failures = results.filter((result) => result.status === "error");
  const failed = new Set(failures.map((result) => result.membershipId)).size;
  const total = membershipIds.length;
  await apiCall("/internal/discord-sync/community-result", {
    status: failed ? "error" : "ok",
    detail: `Synced ${total - failed} of ${total} linked members`,
    ...(failed
      ? { error: `${failed} of ${total} linked members failed. The first: ${failures[0].error}` }
      : {})
  });
  return results;
}

/**
 * Sync the member behind an account. When it was just unlinked from a Discord account, that
 * one gives up the roles we gave it first.
 */
export async function reconcileAccount(
  accountId: string,
  unlinkedDiscordUserId: string | null
): Promise<MemberSyncResult[]> {
  const { membershipId } = await apiCall<{ membershipId: string | null }>(
    "/internal/discord-sync/account-membership",
    { accountId }
  );
  if (!membershipId) return [];
  if (unlinkedDiscordUserId) await removeSyncedRoles(membershipId, unlinkedDiscordUserId);
  return reconcileMember(membershipId);
}

async function removeSyncedRoles(membershipId: string, discordUserId: string): Promise<void> {
  const { members, connections } = await memberPlan(membershipId);
  for (const connection of connections) {
    for (const roleId of members[0]?.syncedRoleIds[connection.id] ?? []) {
      // Best effort: they may have left the server, or the role may be gone.
      await removeGuildMemberRole(connection.guildId, discordUserId, roleId).catch(() => undefined);
    }
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof DiscordNotConfiguredError) return "Discord bot is not configured";
  if (err && typeof err === "object" && "message" in err) return String(err.message);
  return String(err);
}
