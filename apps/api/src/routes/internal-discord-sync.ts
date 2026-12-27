import type { FastifyInstance } from "fastify";
import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { isInternalSecret } from "@open8/service-config";
import type { DiscordSyncStatus } from "@open8/types";

import { appliedMappingIds } from "../lib/discord-sync";
import { unauthorized, validationError } from "../lib/errors";

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw validationError(`${field} is required`);
  }
  return value.trim();
}

function groupByMember<Row extends { membershipId: string }>(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row.membershipId);
    if (group) group.push(row);
    else groups.set(row.membershipId, [row]);
  }
  return groups;
}

const EVENT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * What the bot needs to work out who should have which roles: one member, or everyone
 * who linked Discord. A preview also counts the mappings that haven't taken effect yet.
 */
async function syncPlan(input: { membershipId: string } | { preview: true }) {
  const membershipId = "membershipId" in input ? input.membershipId : null;
  const { communityMemberships, platformAccounts, memberRankAssignments, ranks } = schema;
  const { memberDepartmentAssignments, departments, discordConnections, discordMemberState } =
    schema;

  const [connections, mappings, members, rankRows, departmentRows, states, allRanks] =
    await Promise.all([
      db.select().from(discordConnections).where(isNull(discordConnections.archivedAt)),
      db.select().from(schema.discordRoleMappings),
      db
        .select({
          membershipId: communityMemberships.id,
          status: communityMemberships.status,
          displayName: communityMemberships.displayName,
          robloxUsername: communityMemberships.robloxUsername,
          discordUserId: platformAccounts.discordUserId
        })
        .from(communityMemberships)
        .innerJoin(platformAccounts, eq(communityMemberships.accountId, platformAccounts.id))
        .where(
          membershipId
            ? eq(communityMemberships.id, membershipId)
            : isNotNull(platformAccounts.discordUserId)
        ),
      db
        .select({
          membershipId: memberRankAssignments.membershipId,
          rankId: ranks.id,
          departmentId: ranks.departmentId,
          position: ranks.position
        })
        .from(memberRankAssignments)
        .innerJoin(ranks, eq(memberRankAssignments.rankId, ranks.id))
        .where(
          and(
            membershipId ? eq(memberRankAssignments.membershipId, membershipId) : undefined,
            isNull(memberRankAssignments.removedAt),
            isNull(ranks.archivedAt)
          )
        ),
      db
        .select({
          membershipId: memberDepartmentAssignments.membershipId,
          departmentId: departments.id
        })
        .from(memberDepartmentAssignments)
        .innerJoin(departments, eq(memberDepartmentAssignments.departmentId, departments.id))
        .where(
          and(
            membershipId ? eq(memberDepartmentAssignments.membershipId, membershipId) : undefined,
            isNull(memberDepartmentAssignments.removedAt),
            isNull(departments.archivedAt)
          )
        ),
      db
        .select()
        .from(discordMemberState)
        .where(membershipId ? eq(discordMemberState.membershipId, membershipId) : undefined),
      db
        .select({ id: ranks.id, departmentId: ranks.departmentId, position: ranks.position })
        .from(ranks)
        .where(isNull(ranks.archivedAt))
    ]);

  const ranksOf = groupByMember(rankRows);
  const departmentsOf = groupByMember(departmentRows);
  const statesOf = groupByMember(states);

  return {
    members: members.map((member) => ({
      ...member,
      ranks: ranksOf.get(member.membershipId) ?? [],
      departmentIds: (departmentsOf.get(member.membershipId) ?? []).map((row) => row.departmentId),
      /** The roles the last sync gave them, by connection. */
      syncedRoleIds: Object.fromEntries(
        (statesOf.get(member.membershipId) ?? []).map((row) => [row.connectionId, row.syncedRoleIds])
      )
    })),
    communityRanks: allRanks,
    connections: connections
      .filter((connection) => connection.status !== "disconnected")
      .map((connection) => {
        const applied = new Set(appliedMappingIds(connection));
        return {
          ...connection,
          mappings: mappings.filter(
            (mapping) =>
              mapping.connectionId === connection.id && (!membershipId || applied.has(mapping.id))
          )
        };
      })
  };
}

export async function registerInternalDiscordSyncRoutes(app: FastifyInstance) {
  await app.register(async (internal) => {
    internal.addHook("preHandler", async (request) => {
      if (!isInternalSecret(request.headers["x-internal-secret"])) {
        throw unauthorized("Invalid internal secret");
      }
    });

    internal.post("/internal/discord-sync/member-plan", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      return syncPlan({ membershipId: requiredString(body.membershipId, "membershipId") });
    });

    internal.post("/internal/discord-sync/preview-plan", async () => syncPlan({ preview: true }));

    internal.post("/internal/discord-sync/community-members", async () => {
      const rows = await db
        .select({ id: schema.communityMemberships.id })
        .from(schema.communityMemberships)
        .innerJoin(
          schema.platformAccounts,
          eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
        )
        .where(isNotNull(schema.platformAccounts.discordUserId));
      return { membershipIds: rows.map((row) => row.id) };
    });

    internal.post("/internal/discord-sync/account-membership", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const membership = await db.query.communityMemberships.findFirst({
        where: eq(
          schema.communityMemberships.accountId,
          requiredString(body.accountId, "accountId")
        )
      });
      return { membershipId: membership?.id ?? null };
    });

    internal.post("/internal/discord-sync/result", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const connectionId = requiredString(body.connectionId, "connectionId");
      const membershipId = requiredString(body.membershipId, "membershipId");
      const status = requiredString(body.status, "status") as DiscordSyncStatus;
      const now = new Date();
      const state = {
        lastStatus: status,
        lastError: typeof body.error === "string" ? body.error : null,
        // Left out when the sync didn't get as far as the roles, so they aren't forgotten.
        ...(Array.isArray(body.syncedRoleIds)
          ? { syncedRoleIds: body.syncedRoleIds.filter((id) => typeof id === "string") }
          : {}),
        lastSyncedAt: now
      };
      await db
        .insert(schema.discordMemberState)
        .values({ connectionId, membershipId, ...state })
        .onConflictDoUpdate({
          target: [schema.discordMemberState.membershipId, schema.discordMemberState.connectionId],
          set: { ...state, updatedAt: now }
        });
      await Promise.all([
        db.insert(schema.discordSyncEvents).values({
          connectionId,
          membershipId,
          kind: "member_reconcile",
          status,
          detail: typeof body.detail === "string" ? body.detail : null,
          error: typeof body.error === "string" ? body.error : null
        }),
        db
          .update(schema.discordConnections)
          .set({ lastSyncedAt: now })
          .where(eq(schema.discordConnections.id, connectionId))
      ]);
      return { ok: true };
    });

    internal.post("/internal/discord-sync/community-result", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      await db.insert(schema.discordSyncEvents).values({
        connectionId: null,
        membershipId: null,
        kind: "community_resync",
        status: requiredString(body.status, "status") as DiscordSyncStatus,
        detail: typeof body.detail === "string" ? body.detail : null,
        error: typeof body.error === "string" ? body.error : null
      });
      await db
        .delete(schema.discordSyncEvents)
        .where(lt(schema.discordSyncEvents.createdAt, new Date(Date.now() - EVENT_RETENTION_MS)));
      return { ok: true };
    });
  });
}
