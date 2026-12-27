import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import {
  canManageDepartment,
  canRankGrant,
  hasPermission,
  hasCommunityPermission,
  isCommunityOwner,
  permissionTier,
  rankPermissionKeys,
  type PermissionKey,
  type PermissionSubject
} from "@open8/permissions";
import type { AuditActionType } from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { triggerMemberSync } from "../lib/discord-sync";
import { broadcastCadAccessChanged } from "../lib/cad-realtime";

/**
 * Department-scoped authority for a rank action. Department ranks are governed
 * by the matching department permission; community-wide ranks require staff.
 */
function canManageInDepartment(
  subject: PermissionSubject,
  key: PermissionKey,
  departmentId: string | null
) {
  return departmentId
    ? canManageDepartment(subject, key, departmentId)
    : hasCommunityPermission(subject, key);
}

/** A rank's scope: department ranks have a department; community ranks don't. */
function rankScope(departmentId: string | null): "department" | "community" {
  return departmentId ? "department" : "community";
}

/** The permission keys a rank actually grants, given its admin flag and scope. */
function effectiveRankKeys(
  isAdmin: boolean,
  scope: "department" | "community",
  permissions: readonly string[]
): PermissionKey[] {
  return isAdmin
    ? rankPermissionKeys(scope)
    : permissions.filter((key): key is PermissionKey => canRankGrant(key, scope));
}

/** Reject permissions a rank of this scope may not carry (e.g. community-tier on a department rank). */
function assertPermissionsValidForScope(permissions: readonly string[], scope: "department" | "community") {
  for (const key of permissions) {
    if (!canRankGrant(key, scope)) {
      throw validationError(
        `Permission ${key} is community-wide and can only be granted by a community rank`
      );
    }
  }
}

/**
 * Escalation guard: a non-owner can only put on (or hand out) a rank the
 * permissions they themselves hold for that rank's department. Community ranks
 * are checked community-wide.
 */
function assertCanGrant(
  subject: PermissionSubject,
  keys: readonly PermissionKey[],
  departmentId: string | null
) {
  if (isCommunityOwner(subject)) return;
  for (const key of keys) {
    if (!hasPermission(subject, { key, departmentId: departmentId ?? undefined })) {
      throw forbidden("You can't grant a permission you don't have yourself.");
    }
  }
}

interface RankParams {
  rankId: string;
}

interface RankMemberParams extends RankParams {
  membershipId: string;
}

interface RankListQuery {
  departmentId?: string;
}

interface RankBody {
  name?: unknown;
  departmentId?: unknown;
  position?: unknown;
  iconUrl?: unknown;
  permissions?: unknown;
  isAdmin?: unknown;
  reason?: unknown;
}

function parseRankPermissions(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw validationError("permissions must be an array of permission keys");
  }

  const keys = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string" || permissionTier(entry) === undefined) {
      throw validationError(`Invalid rank permission: ${String(entry)}`);
    }
    keys.add(entry);
  }
  return [...keys];
}

function parseRankIsAdmin(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw validationError("isAdmin must be a boolean");
  }
  return value;
}

interface ReorderBody {
  ranks?: unknown;
  reason?: unknown;
}

interface RankAssignmentBody {
  reason?: unknown;
}

export async function registerRankRoutes(app: FastifyInstance) {
  app.get(
    "/v1/ranks",
    async (request: FastifyRequest<{ Querystring: RankListQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const departmentId = parseOptionalQueryString(request.query.departmentId, "departmentId", 36);
      if (departmentId) {
        await ensureDepartment(departmentId);
      }

      if (
        !canManageInDepartment(access.subject, "cms.departments.read", departmentId ?? null) &&
        !canManageInDepartment(access.subject, "cms.ranks.manage", departmentId ?? null)
      ) {
        throw forbidden();
      }

      const ranks = await db
        .select()
        .from(schema.ranks)
        .where(
          and(
            departmentId ? eq(schema.ranks.departmentId, departmentId) : undefined,
            isNull(schema.ranks.archivedAt)
          )
        )
        .orderBy(asc(schema.ranks.departmentId), asc(schema.ranks.position), asc(schema.ranks.name));

      return { ranks };
    }
  );

  app.post(
    "/v1/ranks",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const input = parseCreateRankBody(request.body);
      const access = await getCommunityAccess(context);

      if (!canManageInDepartment(access.subject, "cms.ranks.manage", input.departmentId ?? null)) {
        throw forbidden();
      }

      const scope = rankScope(input.departmentId ?? null);
      if (!input.isAdmin) {
        assertPermissionsValidForScope(input.permissions, scope);
      }
      assertCanGrant(
        access.subject,
        effectiveRankKeys(input.isAdmin, scope, input.permissions),
        input.departmentId ?? null
      );

      if (input.departmentId) {
        await ensureDepartment(input.departmentId);
      }

      const rank = await db.transaction(async (tx) => {
        await ensureRankNameAvailable(tx, input.departmentId, input.name);
        const position = input.position ?? (await nextRankPosition(tx, input.departmentId));

        const [created] = await tx
          .insert(schema.ranks)
          .values({
            departmentId: input.departmentId ?? null,
            name: input.name,
            position,
            iconUrl: input.iconUrl ?? null,
            permissions: input.permissions,
            isAdmin: input.isAdmin
          })
          .returning();

        await recordRankAudit(tx, {
          actorAccountId: context.account.id,
          rankId: created.id,
          action: "rank.created",
          reason: input.reason,
          metadata: { rank: created }
        });

        return created;
      });

      broadcastCadAccessChanged("rank.created");
      return { rank };
    }
  );

  app.post(
    "/v1/ranks/reorder",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const input = parseReorderBody(request.body);
      const access = await getCommunityAccess(context);

      const ranks = await db.transaction(async (tx) => {
        const existing = await tx
          .select()
          .from(schema.ranks)
          .where(isNull(schema.ranks.archivedAt));
        const byId = new Map(existing.map((rank) => [rank.id, rank]));

        for (const item of input.ranks) {
          if (!byId.has(item.rankId)) {
            throw notFound("Rank was not found");
          }
        }

        const departmentIds = new Set(input.ranks.map((item) => byId.get(item.rankId)!.departmentId));
        for (const deptId of departmentIds) {
          if (!canManageInDepartment(access.subject, "cms.ranks.manage", deptId)) {
            throw forbidden();
          }
        }

        const updated = [];
        for (const item of input.ranks) {
          const [rank] = await tx
            .update(schema.ranks)
            .set({ position: item.position, updatedAt: new Date() })
            .where(eq(schema.ranks.id, item.rankId))
            .returning();
          updated.push(rank);
        }

        await recordRankAudit(tx, {
          actorAccountId: context.account.id,
          rankId: null,
          action: "rank.reordered",
          reason: input.reason,
          metadata: {
            previous: input.ranks.map((item) => ({
              rankId: item.rankId,
              position: byId.get(item.rankId)?.position
            })),
            next: input.ranks
          }
        });

        return updated;
      });

      broadcastCadAccessChanged("rank.reordered");
      return { ranks };
    }
  );

  app.get(
    "/v1/ranks/:rankId",
    async (request: FastifyRequest<{ Params: RankParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const rank = await ensureRank(db, request.params.rankId);
      if (!canManageInDepartment(access.subject, "cms.departments.read", rank.departmentId)) {
        throw forbidden();
      }

      return { rank: await getRankDetail(request.params.rankId) };
    }
  );

  app.patch(
    "/v1/ranks/:rankId",
    async (request: FastifyRequest<{ Params: RankParams }>) => {
      const context = await requireRequestContext(request);
      const input = parseUpdateRankBody(request.body);
      const access = await getCommunityAccess(context);

      if (Object.keys(input.values).length === 0) {
        throw validationError("At least one rank field must be provided");
      }

      const current = await ensureRank(db, request.params.rankId);
      const nextDepartmentId =
        input.values.departmentId === undefined ? current.departmentId : input.values.departmentId;

      // System ranks (Owner, Everyone) keep their name and scope; only their
      // permissions are editable.
      if (current.systemKey) {
        const renamed = input.values.name !== undefined && input.values.name !== current.name;
        const rescoped =
          input.values.departmentId !== undefined &&
          (input.values.departmentId ?? null) !== current.departmentId;
        if (renamed || rescoped) {
          throw blocked("A system rank's name and scope can't be changed.");
        }
      }

      // Authority over the rank's current department (and the target one, if moving).
      if (
        !canManageInDepartment(access.subject, "cms.ranks.manage", current.departmentId) ||
        !canManageInDepartment(access.subject, "cms.ranks.manage", nextDepartmentId)
      ) {
        throw forbidden();
      }

      // Tier + escalation guards on the rank's resulting permission set.
      const nextScope = rankScope(nextDepartmentId);
      const nextPermissions = (input.values.permissions ?? current.permissions) as string[];
      const nextIsAdmin = input.values.isAdmin ?? current.isAdmin;
      if (!nextIsAdmin) {
        assertPermissionsValidForScope(nextPermissions, nextScope);
      }
      const previousKeys = effectiveRankKeys(
        current.isAdmin,
        rankScope(current.departmentId),
        current.permissions
      );
      const nextKeys = effectiveRankKeys(nextIsAdmin, nextScope, nextPermissions);
      const scopeChanged = (current.departmentId ?? null) !== (nextDepartmentId ?? null);
      const addedKeys = nextKeys.filter((key) => scopeChanged || !previousKeys.includes(key));
      assertCanGrant(access.subject, addedKeys, nextDepartmentId ?? null);

      const nextName = input.values.name === undefined ? current.name : input.values.name;

      if (nextDepartmentId) {
        await ensureDepartment(nextDepartmentId);
      }

      if (nextName !== current.name || nextDepartmentId !== current.departmentId) {
        await ensureRankNameAvailable(db, nextDepartmentId ?? null, nextName as string, current.id);
      }

      const [rank] = await db
        .update(schema.ranks)
        .set({ ...input.values, updatedAt: new Date() })
        .where(eq(schema.ranks.id, current.id))
        .returning();

      await recordRankAudit(db, {
        actorAccountId: context.account.id,
        rankId: rank.id,
        action: "rank.updated",
        reason: input.reason,
        metadata: {
          changedFields: input.changedFields,
          previous: pickRankFields(current, input.changedFields),
          next: pickRankFields(rank, input.changedFields)
        }
      });

      broadcastCadAccessChanged("rank.updated");
      return { rank };
    }
  );

  app.delete(
    "/v1/ranks/:rankId",
    async (request: FastifyRequest<{ Params: RankParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const rank = await ensureRank(db, request.params.rankId);
      if (rank.systemKey) {
        throw blocked("Built-in ranks (Owner, Everyone) can't be deleted.");
      }
      if (!canManageInDepartment(access.subject, "cms.ranks.manage", rank.departmentId)) {
        throw forbidden();
      }

      await db.transaction(async (tx) => {
        const now = new Date();
        await tx
          .update(schema.ranks)
          .set({ archivedAt: now, archivedByAccountId: context.account.id, updatedAt: now })
          .where(eq(schema.ranks.id, rank.id));

        // Drop the rank from anyone who holds it (they fall back to the Everyone baseline).
        await tx
          .update(schema.memberRankAssignments)
          .set({ removedAt: now, removedByAccountId: context.account.id })
          .where(
            and(
              eq(schema.memberRankAssignments.rankId, rank.id),
              isNull(schema.memberRankAssignments.removedAt)
            )
          );

        await recordRankAudit(tx, {
          actorAccountId: context.account.id,
          rankId: rank.id,
          action: "rank.updated",
          metadata: { change: "archived", rank }
        });
      });

      broadcastCadAccessChanged("rank.archived");
      return { ok: true };
    }
  );

  app.post(
    "/v1/ranks/:rankId/promote/:membershipId",
    async (request: FastifyRequest<{ Params: RankMemberParams }>) => assignRank(request)
  );

  app.post(
    "/v1/ranks/:rankId/members/:membershipId",
    async (request: FastifyRequest<{ Params: RankMemberParams }>) => assignRank(request)
  );

  app.post(
    "/v1/ranks/:rankId/demote/:membershipId",
    async (request: FastifyRequest<{ Params: RankMemberParams }>) => removeRank(request)
  );

  app.delete(
    "/v1/ranks/:rankId/members/:membershipId",
    async (request: FastifyRequest<{ Params: RankMemberParams }>) => removeRank(request)
  );
}

async function assignRank(request: FastifyRequest<{ Params: RankMemberParams }>) {
  const context = await requireRequestContext(request);
  const input = parseRankAssignmentBody(request.body);
  const access = await getCommunityAccess(context);
  return applyRankAssignment(
    access,
    request.log,
    request.params.rankId,
    request.params.membershipId,
    input.reason
  );
}

async function removeRank(request: FastifyRequest<{ Params: RankMemberParams }>) {
  const context = await requireRequestContext(request);
  const input = parseRankAssignmentBody(request.body);
  const access = await getCommunityAccess(context);
  return applyRankRemoval(
    access,
    request.log,
    request.params.rankId,
    request.params.membershipId,
    input.reason
  );
}

/**
 * Assign a rank with every guard the HTTP route applies (department authority,
 * escalation guard, one-rank-per-ladder replacement), then resync
 * Discord roles. Shared by the rank routes and the bot's internal Discord
 * routes; the actor is `access`'s member.
 */
export async function applyRankAssignment(
  access: CommunityAccess,
  log: FastifyBaseLogger,
  rankId: string,
  membershipId: string,
  reason?: string
) {
  const actorAccountId = access.membership.accountId;

  const result = await db.transaction(async (tx) => {
    const rank = await ensureRank(tx, rankId);
    if (rank.systemKey) {
      throw blocked("System ranks (Owner, Everyone) can't be assigned directly.");
    }
    if (!canManageInDepartment(access.subject, "cms.members.manage", rank.departmentId)) {
      throw forbidden();
    }
    // You can't hand out a rank whose permissions exceed your own.
    assertCanGrant(
      access.subject,
      effectiveRankKeys(rank.isAdmin, rankScope(rank.departmentId), rank.permissions),
      rank.departmentId
    );
    const membership = await ensureActiveMember(tx, membershipId);

    if (rank.departmentId) {
      await ensureMemberInDepartment(tx, rank.departmentId, membership.id);
    }

    const existing = await tx.query.memberRankAssignments.findFirst({
      where: and(
        eq(schema.memberRankAssignments.rankId, rank.id),
        eq(schema.memberRankAssignments.membershipId, membership.id),
        isNull(schema.memberRankAssignments.removedAt)
      )
    });

    if (existing) {
      throw conflict("Member already has this rank");
    }

    const oldAssignments = await tx
      .select({ assignment: schema.memberRankAssignments, rank: schema.ranks })
      .from(schema.memberRankAssignments)
      .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
      .where(
        and(
          eq(schema.memberRankAssignments.membershipId, membership.id),
          rank.departmentId
            ? eq(schema.ranks.departmentId, rank.departmentId)
            : isNull(schema.ranks.departmentId),
          isNull(schema.memberRankAssignments.removedAt),
          isNull(schema.ranks.archivedAt)
        )
      );

    for (const row of oldAssignments) {
      await tx
        .update(schema.memberRankAssignments)
        .set({ removedAt: new Date(), removedByAccountId: actorAccountId })
        .where(eq(schema.memberRankAssignments.id, row.assignment.id));
    }

    const [assignment] = await tx
      .insert(schema.memberRankAssignments)
      .values({
        membershipId: membership.id,
        rankId: rank.id,
        assignedByAccountId: actorAccountId
      })
      .returning();

    await recordRankAudit(tx, {
      actorAccountId,
      rankId: rank.id,
      action: "rank.updated",
      reason,
      metadata: {
        change: "member_promoted",
        membershipId: membership.id,
        assignmentId: assignment.id,
        replacedAssignmentIds: oldAssignments.map((row) => row.assignment.id)
      }
    });

    return { rank, membership, assignment, replacedAssignments: oldAssignments.map((row) => row.assignment) };
  });

  triggerMemberSync(result.membership.id, log);
  broadcastCadAccessChanged("rank.member_promoted");

  return result;
}

/**
 * Remove a rank assignment with the HTTP route's guards. Shared by the rank
 * routes and the bot's internal Discord routes.
 */
export async function applyRankRemoval(
  access: CommunityAccess,
  log: FastifyBaseLogger,
  rankId: string,
  membershipId: string,
  reason?: string
) {
  const actorAccountId = access.membership.accountId;

  const result = await db.transaction(async (tx) => {
    const rank = await ensureRank(tx, rankId);
    if (!canManageInDepartment(access.subject, "cms.members.manage", rank.departmentId)) {
      throw forbidden();
    }
    const membership = await ensureMember(tx, membershipId);
    const assignment = await tx.query.memberRankAssignments.findFirst({
      where: and(
        eq(schema.memberRankAssignments.rankId, rank.id),
        eq(schema.memberRankAssignments.membershipId, membership.id),
        isNull(schema.memberRankAssignments.removedAt)
      )
    });

    if (!assignment) {
      throw notFound("Member does not have this rank");
    }

    const [removed] = await tx
      .update(schema.memberRankAssignments)
      .set({ removedAt: new Date(), removedByAccountId: actorAccountId })
      .where(eq(schema.memberRankAssignments.id, assignment.id))
      .returning();

    await recordRankAudit(tx, {
      actorAccountId,
      rankId: rank.id,
      action: "rank.updated",
      reason,
      metadata: {
        change: "member_demoted",
        membershipId: membership.id,
        assignmentId: assignment.id
      }
    });

    return { rank, membership, assignment: removed };
  });

  triggerMemberSync(result.membership.id, log);
  broadcastCadAccessChanged("rank.member_demoted");

  return result;
}



async function getRankDetail(rankId: string) {
  const rank = await ensureRank(db, rankId);
  const members = await db
    .select({
      assignment: schema.memberRankAssignments,
      membership: schema.communityMemberships,
      account: schema.platformAccounts
    })
    .from(schema.memberRankAssignments)
    .innerJoin(schema.communityMemberships, eq(schema.memberRankAssignments.membershipId, schema.communityMemberships.id))
    .innerJoin(schema.platformAccounts, eq(schema.communityMemberships.accountId, schema.platformAccounts.id))
    .where(
      and(
        eq(schema.memberRankAssignments.rankId, rank.id),
        isNull(schema.memberRankAssignments.removedAt)
      )
    )
    .orderBy(asc(schema.platformAccounts.displayName));

  return { ...rank, members };
}

async function ensureRank(tx: DbExecutor, rankId: string) {
  const rank = await tx.query.ranks.findFirst({
    where: and(eq(schema.ranks.id, rankId), isNull(schema.ranks.archivedAt))
  });

  if (!rank) {
    throw notFound("Rank was not found");
  }

  return rank;
}

async function ensureDepartment(departmentId: string) {
  const department = await db.query.departments.findFirst({
    where: and(eq(schema.departments.id, departmentId), isNull(schema.departments.archivedAt))
  });

  if (!department) {
    throw notFound("Department was not found");
  }

  return department;
}

async function ensureMember(tx: DbExecutor, membershipId: string) {
  const membership = await tx.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.id, membershipId)
  });

  if (!membership) {
    throw notFound("Member was not found");
  }

  return membership;
}

async function ensureActiveMember(tx: DbExecutor, membershipId: string) {
  const membership = await ensureMember(tx, membershipId);
  if (membership.status !== "active") {
    throw blocked("Only active members can be assigned ranks");
  }

  return membership;
}

async function ensureMemberInDepartment(tx: DbExecutor, departmentId: string, membershipId: string) {
  const assignment = await tx.query.memberDepartmentAssignments.findFirst({
    where: and(
      eq(schema.memberDepartmentAssignments.departmentId, departmentId),
      eq(schema.memberDepartmentAssignments.membershipId, membershipId),
      isNull(schema.memberDepartmentAssignments.removedAt)
    )
  });

  if (!assignment) {
    throw blocked("Member must be assigned to the rank's department first");
  }

  return assignment;
}

async function ensureRankNameAvailable(tx: DbExecutor, 
  departmentId: string | null | undefined,
  name: string,
  exceptRankId?: string
) {
  const existing = await tx.query.ranks.findFirst({
    where: and(
      departmentId ? eq(schema.ranks.departmentId, departmentId) : isNull(schema.ranks.departmentId),
      eq(schema.ranks.name, name),
      isNull(schema.ranks.archivedAt)
    )
  });

  if (existing && existing.id !== exceptRankId) {
    throw conflict("A rank with this name already exists in this scope");
  }
}

async function nextRankPosition(tx: DbExecutor, departmentId: string | null | undefined) {
  const ranks = await tx
    .select({ position: schema.ranks.position })
    .from(schema.ranks)
    .where(
      and(
        departmentId ? eq(schema.ranks.departmentId, departmentId) : isNull(schema.ranks.departmentId),
        isNull(schema.ranks.archivedAt)
      )
    )
    .orderBy(desc(schema.ranks.position))
    .limit(1);

  return (ranks[0]?.position ?? -1) + 1;
}

async function recordRankAudit(
  tx: Pick<typeof db, "insert">,
  input: {
    actorAccountId: string;
    rankId: string | null;
    action: AuditActionType;
    reason?: string;
    metadata?: Record<string, unknown>;
  }
) {
  await tx.insert(schema.auditLogs).values({
    actorAccountId: input.actorAccountId,
    area: "rank",
    action: input.action,
    objectType: "rank",
    objectId: input.rankId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? {}
  });
}

function parseCreateRankBody(body: unknown) {
  const value = parseObject(body) as RankBody;

  return {
    name: requiredString(value.name, "name", 2, 120),
    departmentId: optionalNullableString(value.departmentId, "departmentId", 36),
    position: optionalInteger(value.position, "position", 0, 10000),
    iconUrl: optionalNullableString(value.iconUrl, "iconUrl", 512),
    permissions: parseRankPermissions(value.permissions) ?? [],
    isAdmin: parseRankIsAdmin(value.isAdmin) ?? false,
    reason: optionalString(value.reason, "reason", 500)
  };
}

function parseUpdateRankBody(body: unknown) {
  const value = parseObject(body) as RankBody;
  const values: Partial<typeof schema.ranks.$inferInsert> = {};
  const changedFields: string[] = [];

  assignOptional(values, changedFields, "name", optionalString(value.name, "name", 120, 2));
  assignOptional(values, changedFields, "departmentId", optionalNullableString(value.departmentId, "departmentId", 36));
  assignOptional(values, changedFields, "position", optionalInteger(value.position, "position", 0, 10000));
  assignOptional(values, changedFields, "iconUrl", optionalNullableString(value.iconUrl, "iconUrl", 512));

  const permissions = parseRankPermissions(value.permissions);
  if (permissions !== undefined) {
    values.permissions = permissions;
    changedFields.push("permissions");
  }

  const isAdmin = parseRankIsAdmin(value.isAdmin);
  if (isAdmin !== undefined) {
    values.isAdmin = isAdmin;
    changedFields.push("isAdmin");
  }

  return {
    values,
    changedFields,
    reason: optionalString(value.reason, "reason", 500)
  };
}

function parseReorderBody(body: unknown) {
  const value = parseObject(body) as ReorderBody;
  if (!Array.isArray(value.ranks) || value.ranks.length === 0) {
    throw validationError("ranks must be a non-empty array");
  }

  return {
    ranks: value.ranks.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw validationError(`ranks[${index}] must be an object`);
      }

      const rank = item as { rankId?: unknown; position?: unknown };
      return {
        rankId: requiredString(rank.rankId, `ranks[${index}].rankId`, 36, 36),
        position: requiredInteger(rank.position, `ranks[${index}].position`, 0, 10000)
      };
    }),
    reason: optionalString(value.reason, "reason", 500)
  };
}

function parseRankAssignmentBody(body: unknown) {
  if (body === undefined) {
    return {};
  }

  const value = parseObject(body) as RankAssignmentBody;
  return { reason: optionalString(value.reason, "reason", 500) };
}

function parseObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object");
  }

  return body as Record<string, unknown>;
}

function parseOptionalQueryString(value: unknown, field: string, maxLength: number) {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw validationError(`${field} must be a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.length > maxLength) {
    throw validationError(`${field} must be at most ${maxLength} characters`);
  }

  return trimmed;
}

function requiredString(value: unknown, field: string, minLength: number, maxLength: number) {
  const parsed = optionalString(value, field, maxLength, minLength);
  if (parsed === undefined) {
    throw validationError(`${field} is required`);
  }

  return parsed;
}

function optionalString(value: unknown, field: string, maxLength: number, minLength = 0) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || typeof value !== "string") {
    throw validationError(`${field} must be a string`);
  }

  const trimmed = value.trim();
  if (trimmed.length < minLength) {
    throw validationError(`${field} must be at least ${minLength} characters`);
  }

  if (trimmed.length > maxLength) {
    throw validationError(`${field} must be at most ${maxLength} characters`);
  }

  return trimmed;
}

function optionalNullableString(value: unknown, field: string, maxLength: number) {
  if (value === null) {
    return null;
  }

  return optionalString(value, field, maxLength);
}

function requiredInteger(value: unknown, field: string, min: number, max: number): number {
  const parsed = optionalInteger(value, field, min, max);
  if (parsed === undefined) {
    throw validationError(`${field} is required`);
  }

  return parsed;
}

function optionalInteger(value: unknown, field: string, min: number, max: number): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw validationError(`${field} must be an integer`);
  }

  if (value < min || value > max) {
    throw validationError(`${field} must be between ${min} and ${max}`);
  }

  return value;
}

function assignOptional(
  values: Record<string, unknown>,
  changedFields: string[],
  field: string,
  value: unknown
) {
  if (value !== undefined) {
    values[field] = value;
    changedFields.push(field);
  }
}

function pickRankFields(rank: typeof schema.ranks.$inferSelect, fields: readonly string[]) {
  return Object.fromEntries(fields.map((field) => [field, rank[field as keyof typeof rank]]));
}
