import type { FastifyInstance } from "fastify";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import type { DiscordSyncStatus } from "@openten8/types";

import { env } from "../lib/env";
import { unauthorized, validationError } from "../lib/errors";

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw validationError(`${field} is required`);
  }
  return value.trim();
}

async function memberPlan(membershipId: string) {
  const [connections, memberRows, rankRows, departmentRows, communityRanks] = await Promise.all([
    db
      .select()
      .from(schema.discordConnections)
      .where(isNull(schema.discordConnections.archivedAt)),
    db
      .select({
        status: schema.communityMemberships.status,
        displayName: schema.communityMemberships.displayName,
        robloxUsername: schema.communityMemberships.robloxUsername,
        discordUserId: schema.platformAccounts.discordUserId
      })
      .from(schema.communityMemberships)
      .innerJoin(
        schema.platformAccounts,
        eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
      )
      .where(eq(schema.communityMemberships.id, membershipId))
      .limit(1),
    db
      .select({
        rankId: schema.ranks.id,
        departmentId: schema.ranks.departmentId,
        position: schema.ranks.position
      })
      .from(schema.memberRankAssignments)
      .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
      .where(
        and(
          eq(schema.memberRankAssignments.membershipId, membershipId),
          isNull(schema.memberRankAssignments.removedAt),
          isNull(schema.ranks.archivedAt)
        )
      ),
    db
      .select({ departmentId: schema.departments.id })
      .from(schema.memberDepartmentAssignments)
      .innerJoin(
        schema.departments,
        eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id)
      )
      .where(
        and(
          eq(schema.memberDepartmentAssignments.membershipId, membershipId),
          isNull(schema.memberDepartmentAssignments.removedAt),
          isNull(schema.departments.archivedAt)
        )
      ),
    db
      .select({
        id: schema.ranks.id,
        departmentId: schema.ranks.departmentId,
        position: schema.ranks.position
      })
      .from(schema.ranks)
      .where(isNull(schema.ranks.archivedAt))
  ]);

  const activeConnections = connections.filter((connection) => connection.status !== "disconnected");
  const mappings = activeConnections.length
    ? await db
        .select()
        .from(schema.discordRoleMappings)
    : [];

  return {
    member: memberRows[0] ?? null,
    subjects: {
      ranks: rankRows,
      departmentIds: departmentRows.map((row) => row.departmentId)
    },
    communityRanks,
    connections: activeConnections.map((connection) => ({
      ...connection,
      mappings: mappings.filter((mapping) => mapping.connectionId === connection.id)
    }))
  };
}

export async function registerInternalDiscordSyncRoutes(app: FastifyInstance) {
  await app.register(async (internal) => {
    internal.addHook("preHandler", async (request) => {
      if (request.headers["x-internal-secret"] !== env.internalSecret) {
        throw unauthorized("Invalid internal secret");
      }
    });

    internal.post("/internal/discord-sync/member-plan", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      return memberPlan(requiredString(body.membershipId, "membershipId"));
    });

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
      await db
        .insert(schema.discordMemberState)
        .values({
          connectionId,
          membershipId,
          lastStatus: status,
          lastError: typeof body.error === "string" ? body.error : null,
          syncedRoleIds: Array.isArray(body.syncedRoleIds)
            ? body.syncedRoleIds.filter((id): id is string => typeof id === "string")
            : [],
          lastSyncedAt: now
        })
        .onConflictDoUpdate({
          target: [schema.discordMemberState.membershipId, schema.discordMemberState.connectionId],
          set: {
            lastStatus: status,
            lastError: typeof body.error === "string" ? body.error : null,
            syncedRoleIds: Array.isArray(body.syncedRoleIds)
              ? body.syncedRoleIds.filter((id): id is string => typeof id === "string")
              : [],
            lastSyncedAt: now,
            updatedAt: now
          }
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
        error: null
      });
      return { ok: true };
    });
  });
}
