import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, count, eq, inArray, isNull, ne, notInArray } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import {
  canManageDepartment,
  hasCommunityPermission,
  holdsPermissionInAnyScope,
  type PermissionSubject
} from "@open8/permissions";
import { departmentColors, type AuditActionType } from "@open8/types";
import { joinDepartment } from "../lib/membership";
import { optionalNullableHexColor } from "../lib/parse";

import { getCommunityAccess, memberIdentity } from "../lib/access";
import { accessChanged } from "../lib/access-changed";
import { loadAuthority, lockMembership } from "../lib/authority";
import { optionalUploadedImage } from "../lib/uploaded-image";
import { dayAt } from "../lib/days";
import { loadLeaveUntil } from "../lib/duty-hours";
import { endDepartmentDuty } from "../lib/cad-duty";
import { uniqueSlug } from "../lib/slug";
import { requireRequestContext } from "../lib/context";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { triggerCommunitySync, triggerMemberSync } from "../lib/discord-sync";
import { broadcastCadAccessChanged } from "../lib/cad-realtime";
import { publishDispatchSnapshot } from "./cad-dispatch";
import { endRankAssignments } from "./ranks";

interface DepartmentParams {
  departmentId: string;
}

interface DepartmentMemberParams extends DepartmentParams {
  membershipId: string;
}

interface DepartmentBody {
  name?: unknown;
  shortName?: unknown;
  callsignFormat?: unknown;
  iconUrl?: unknown;
  color?: unknown;
  description?: unknown;
  settings?: unknown;
}

interface AssignmentBody {
  reason?: unknown;
}

/** People who have left the community keep their row, but they aren't on any roster. */
const onRoster = and(
  isNull(schema.memberDepartmentAssignments.removedAt),
  notInArray(schema.communityMemberships.status, ["removed", "banned"])
);

export async function registerDepartmentRoutes(app: FastifyInstance) {
  app.get(
    "/v1/departments",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!holdsPermissionInAnyScope(access.subject, "cms.departments.read")) {
        throw forbidden();
      }

      const departments = (
        await db
          .select()
          .from(schema.departments)
          .where(isNull(schema.departments.archivedAt))
          .orderBy(asc(schema.departments.name))
      ).filter(({ id }) => canManageDepartment(access.subject, "cms.departments.read", id));

      const ids = departments.map((department) => department.id);
      const memberCounts = new Map<string, number>();
      const rankCounts = new Map<string, number>();

      if (ids.length > 0) {
        const [memberRows, rankRows] = await Promise.all([
          db
            .select({
              departmentId: schema.memberDepartmentAssignments.departmentId,
              total: count()
            })
            .from(schema.memberDepartmentAssignments)
            .innerJoin(
              schema.communityMemberships,
              eq(schema.memberDepartmentAssignments.membershipId, schema.communityMemberships.id)
            )
            .where(and(inArray(schema.memberDepartmentAssignments.departmentId, ids), onRoster))
            .groupBy(schema.memberDepartmentAssignments.departmentId),
          db
            .select({ departmentId: schema.ranks.departmentId, total: count() })
            .from(schema.ranks)
            .where(and(inArray(schema.ranks.departmentId, ids), isNull(schema.ranks.archivedAt)))
            .groupBy(schema.ranks.departmentId)
        ]);

        for (const row of memberRows) memberCounts.set(row.departmentId, Number(row.total));
        for (const row of rankRows) {
          if (row.departmentId) rankCounts.set(row.departmentId, Number(row.total));
        }
      }

      return {
        departments: departments.map((department) => ({
          ...sanitizeDepartment(department),
          memberCount: memberCounts.get(department.id) ?? 0,
          rankCount: rankCounts.get(department.id) ?? 0
        }))
      };
    }
  );

  app.post(
    "/v1/departments",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const input = parseCreateDepartmentBody(request.body);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.departments.manage")) {
        throw forbidden();
      }

      // The URL slug is derived from the short name.
      const slug = await uniqueSlug(input.shortName, (candidate) =>
        deptSlugTaken(candidate)
      );

      const department = await db.transaction(async (tx) => {
        const existing = await tx.$count(schema.departments);
        const [created] = await tx
          .insert(schema.departments)
          .values({
            name: input.name,
            shortName: input.shortName,
            slug,
            callsignFormat: input.callsignFormat ?? null,
            iconUrl: input.iconUrl ?? null,
            color: input.color ?? departmentColors[existing % departmentColors.length],
            description: input.description ?? null,
            settings: input.settings
          })
          .returning();

        await recordDepartmentAudit(tx, {
          actorAccountId: context.account.id,
          departmentId: created.id,
          action: "department.created",
          metadata: { department: created }
        });

        return created;
      });

      broadcastCadAccessChanged("department.created");
      return { department: sanitizeDepartment(department) };
    }
  );

  app.get(
    "/v1/departments/:departmentId",
    async (request: FastifyRequest<{ Params: DepartmentParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const department = await ensureDepartment(db, request.params.departmentId);
      if (!canManageDepartment(access.subject, "cms.departments.read", department.id)) {
        throw forbidden();
      }

      return {
        department: sanitizeDepartmentDetail(
          await getDepartmentDetail(department, dayAt(new Date(), access.community.timezone)),
          access.subject
        )
      };
    }
  );

  app.patch(
    "/v1/departments/:departmentId",
    async (request: FastifyRequest<{ Params: DepartmentParams }>) => {
      const context = await requireRequestContext(request);
      const input = parseUpdateDepartmentBody(request.body);
      const access = await getCommunityAccess(context);

      const current = await ensureDepartment(db, request.params.departmentId);
      if (!canManageDepartment(access.subject, "cms.departments.manage", current.id)) {
        throw forbidden();
      }

      if (Object.keys(input.values).length === 0) {
        throw validationError("At least one department field must be provided");
      }

      // Keep the URL slug in sync with the short name.
      if (typeof input.values.shortName === "string" && input.values.shortName !== current.shortName) {
        input.values.slug = await uniqueSlug(input.values.shortName, (candidate) =>
          deptSlugTaken(candidate, current.id)
        );
      }
      if (input.values.settings) {
        input.values.settings = { ...current.settings, ...input.values.settings };
      }

      const [department] = await db
        .update(schema.departments)
        .set({ ...input.values, updatedAt: new Date() })
        .where(eq(schema.departments.id, current.id))
        .returning();

      await recordDepartmentAudit(db, {
        actorAccountId: context.account.id,
        departmentId: department.id,
        action: "department.updated",
        metadata: {
          changedFields: input.changedFields,
          previous: pickDepartmentFields(current, input.changedFields),
          next: pickDepartmentFields(department, input.changedFields)
        }
      });

      broadcastCadAccessChanged("department.updated");
      return { department: sanitizeDepartment(department) };
    }
  );

  app.post(
    "/v1/departments/:departmentId/archive",
    async (request: FastifyRequest<{ Params: DepartmentParams }>) => {
      const context = await requireRequestContext(request);
      const input = parseAssignmentBody(request.body);
      const access = await getCommunityAccess(context);

      const current = await ensureDepartment(db, request.params.departmentId);
      // It ends everyone's place in it, so running the department isn't enough.
      if (!hasCommunityPermission(access.subject, "cms.departments.manage")) {
        throw forbidden();
      }

      const { department, unitsEnded } = await db.transaction(async (tx) => {
        const now = new Date();
        const archived = { archivedAt: now, archivedByAccountId: context.account.id, updatedAt: now };
        const [updated] = await tx
          .update(schema.departments)
          .set(archived)
          .where(eq(schema.departments.id, current.id))
          .returning();

        // The department takes its ranks and roster with it.
        const ranks = await tx
          .update(schema.ranks)
          .set(archived)
          .where(and(eq(schema.ranks.departmentId, current.id), isNull(schema.ranks.archivedAt)))
          .returning({ id: schema.ranks.id });
        await endRankAssignments(
          tx,
          context.account.id,
          inArray(
            schema.memberRankAssignments.rankId,
            ranks.map((rank) => rank.id)
          ),
          input.reason
        );
        const ended = await endDepartmentDuty(tx, current.id, context.account.id);
        await tx
          .update(schema.memberDepartmentAssignments)
          .set({ removedAt: now, removedByAccountId: context.account.id })
          .where(
            and(
              eq(schema.memberDepartmentAssignments.departmentId, current.id),
              isNull(schema.memberDepartmentAssignments.removedAt)
            )
          );

        await recordDepartmentAudit(tx, {
          actorAccountId: context.account.id,
          departmentId: updated.id,
          action: "department.archived",
          reason: input.reason,
          metadata: { previous: current, next: updated }
        });

        return { department: updated, unitsEnded: ended };
      });

      triggerCommunitySync(request.log);
      await accessChanged("department.archived", request.log);
      if (unitsEnded > 0) await publishDispatchSnapshot();
      return { department: sanitizeDepartment(department) };
    }
  );

  app.post(
    "/v1/departments/:departmentId/members/:membershipId",
    async (request: FastifyRequest<{ Params: DepartmentMemberParams }>) =>
      assignDepartmentMember(request)
  );

  app.delete(
    "/v1/departments/:departmentId/members/:membershipId",
    async (request: FastifyRequest<{ Params: DepartmentMemberParams }>) =>
      removeDepartmentMember(request)
  );

  app.patch(
    "/v1/departments/:departmentId/members/:membershipId/callsign",
    async (request: FastifyRequest<{ Params: DepartmentMemberParams }>) =>
      setDepartmentMemberCallsign(request)
  );
}

async function assignDepartmentMember(request: FastifyRequest<{ Params: DepartmentMemberParams }>) {
  const context = await requireRequestContext(request);
  const input = parseAssignmentBody(request.body);
  const access = await getCommunityAccess(context);
  const department = await ensureDepartment(db, request.params.departmentId);

  if (!canManageDepartment(access.subject, "cms.members.manage", department.id)) {
    throw forbidden();
  }

  const result = await db.transaction(async (tx) => {
    const membership = await ensureActiveMember(tx, request.params.membershipId);
    const existing = await tx.query.memberDepartmentAssignments.findFirst({
      where: and(
        eq(schema.memberDepartmentAssignments.departmentId, department.id),
        eq(schema.memberDepartmentAssignments.membershipId, membership.id),
        isNull(schema.memberDepartmentAssignments.removedAt)
      )
    });

    if (existing) {
      throw conflict("Member is already assigned to this department");
    }

    const assignment = await joinDepartment(
      tx,
      context.account.id,
      department.id,
      membership.id
    );

    await recordDepartmentAudit(tx, {
      actorAccountId: context.account.id,
      departmentId: department.id,
      action: "department.updated",
      reason: input.reason,
      metadata: {
        change: "member_assigned",
        membershipId: membership.id,
        assignmentId: assignment.id
      }
    });

    return { department, membership, assignment };
  });

  triggerMemberSync(result.membership.id, request.log);
  await accessChanged("department.member_assigned", request.log);

  return {
    ...result,
    department: sanitizeDepartment(result.department),
    membership: memberIdentity(result.membership)
  };
}

async function setDepartmentMemberCallsign(request: FastifyRequest<{ Params: DepartmentMemberParams }>) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  const department = await ensureDepartment(db, request.params.departmentId);

  if (!canManageDepartment(access.subject, "cms.members.manage", department.id)) {
    throw forbidden();
  }

  const body = parseObject(request.body) as { callsign?: unknown; reason?: unknown };
  const reason = optionalString(body.reason, "reason", 500);

  const result = await db.transaction(async (tx) => {
    const assignment = await tx.query.memberDepartmentAssignments.findFirst({
      where: and(
        eq(schema.memberDepartmentAssignments.departmentId, department.id),
        eq(schema.memberDepartmentAssignments.membershipId, request.params.membershipId),
        isNull(schema.memberDepartmentAssignments.removedAt)
      )
    });

    if (!assignment) {
      throw notFound("Member is not assigned to this department");
    }

    const callsign = parseCallsign(body.callsign, department.callsignFormat);

    if (callsign) {
      const clash = await tx.query.memberDepartmentAssignments.findFirst({
        where: and(
          eq(schema.memberDepartmentAssignments.departmentId, department.id),
          eq(schema.memberDepartmentAssignments.callsign, callsign),
          isNull(schema.memberDepartmentAssignments.removedAt),
          ne(schema.memberDepartmentAssignments.id, assignment.id)
        )
      });

      if (clash) {
        throw conflict(`Callsign ${callsign} is already in use in this department`);
      }
    }

    const [updated] = await tx
      .update(schema.memberDepartmentAssignments)
      .set({ callsign })
      .where(eq(schema.memberDepartmentAssignments.id, assignment.id))
      .returning();

    await recordDepartmentAudit(tx, {
      actorAccountId: context.account.id,
      departmentId: department.id,
      action: "department.updated",
      reason,
      metadata: {
        change: "member_callsign_set",
        membershipId: request.params.membershipId,
        callsign
      }
    });

    return { department, assignment: updated };
  });

  broadcastCadAccessChanged("department.member_callsign_set");
  return { ...result, department: sanitizeDepartment(result.department) };
}

/** Take a member off the roster, along with their ranks and duty in the department. */
async function removeDepartmentMember(request: FastifyRequest<{ Params: DepartmentMemberParams }>) {
  const context = await requireRequestContext(request);
  const input = parseAssignmentBody(request.body);
  const access = await getCommunityAccess(context);
  const department = await ensureDepartment(db, request.params.departmentId);

  if (!canManageDepartment(access.subject, "cms.members.manage", department.id)) {
    throw forbidden();
  }

  const result = await db.transaction(async (tx) => {
    const membership = await ensureMember(tx, request.params.membershipId);
    const assignment = await tx.query.memberDepartmentAssignments.findFirst({
      where: and(
        eq(schema.memberDepartmentAssignments.departmentId, department.id),
        eq(schema.memberDepartmentAssignments.membershipId, membership.id),
        isNull(schema.memberDepartmentAssignments.removedAt)
      )
    });

    if (!assignment) {
      throw notFound("Member is not assigned to this department");
    }

    // Leaving is fine; anyone else has to be below you.
    if (membership.id !== access.membership.id) {
      const authority = await loadAuthority(tx, access, "cms.members.manage", department.id);
      await authority.assertOutranks(membership);
    }

    await endRankAssignments(
      tx,
      context.account.id,
      and(
        eq(schema.memberRankAssignments.membershipId, membership.id),
        inArray(
          schema.memberRankAssignments.rankId,
          tx
            .select({ id: schema.ranks.id })
            .from(schema.ranks)
            .where(eq(schema.ranks.departmentId, department.id))
        )
      ),
      input.reason
    );
    const unitsEnded = await endDepartmentDuty(
      tx,
      department.id,
      context.account.id,
      membership.id
    );

    const [removed] = await tx
      .update(schema.memberDepartmentAssignments)
      .set({ removedAt: new Date(), removedByAccountId: context.account.id })
      .where(eq(schema.memberDepartmentAssignments.id, assignment.id))
      .returning();

    await recordDepartmentAudit(tx, {
      actorAccountId: context.account.id,
      departmentId: department.id,
      action: "department.updated",
      reason: input.reason,
      metadata: {
        change: "member_removed",
        membershipId: membership.id,
        assignmentId: assignment.id
      }
    });

    return { membership, assignment: removed, unitsEnded };
  });

  triggerMemberSync(result.membership.id, request.log);
  await accessChanged("department.member_removed", request.log);
  if (result.unitsEnded > 0) await publishDispatchSnapshot();

  return {
    department: sanitizeDepartment(department),
    membership: memberIdentity(result.membership),
    assignment: result.assignment
  };
}


async function getDepartmentDetail(
  department: typeof schema.departments.$inferSelect,
  today: string
) {
  const [members, ranks, memberRanks] = await Promise.all([
    db
      .select({
        assignment: {
          id: schema.memberDepartmentAssignments.id,
          assignedAt: schema.memberDepartmentAssignments.assignedAt,
          callsign: schema.memberDepartmentAssignments.callsign
        },
        membership: schema.communityMemberships,
        account: {
          id: schema.platformAccounts.id,
          displayName: schema.platformAccounts.displayName,
          robloxUserId: schema.platformAccounts.robloxUserId,
          robloxUsername: schema.platformAccounts.robloxUsername
        },
        imageUrl: schema.user.image
      })
      .from(schema.memberDepartmentAssignments)
      .innerJoin(
        schema.communityMemberships,
        eq(schema.memberDepartmentAssignments.membershipId, schema.communityMemberships.id)
      )
      .innerJoin(schema.platformAccounts, eq(schema.communityMemberships.accountId, schema.platformAccounts.id))
      .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
      .where(and(eq(schema.memberDepartmentAssignments.departmentId, department.id), onRoster)),
    db
      .select()
      .from(schema.ranks)
      .where(and(eq(schema.ranks.departmentId, department.id), isNull(schema.ranks.archivedAt)))
      .orderBy(asc(schema.ranks.position), asc(schema.ranks.name)),
    // Each member's active rank within this department (one active rank per department).
    db
      .select({
        membershipId: schema.memberRankAssignments.membershipId,
        rank: {
          id: schema.ranks.id,
          name: schema.ranks.name,
          position: schema.ranks.position,
          iconUrl: schema.ranks.iconUrl
        }
      })
      .from(schema.memberRankAssignments)
      .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
      .where(
        and(
          eq(schema.ranks.departmentId, department.id),
          isNull(schema.memberRankAssignments.removedAt),
          isNull(schema.ranks.archivedAt)
        )
      )
  ]);

  const rankByMembership = new Map(memberRanks.map((row) => [row.membershipId, row.rank]));
  const leave = await loadLeaveUntil(
    db,
    members.map(({ membership }) => membership.id),
    today
  );
  const membersWithRank = members.map((member) => ({
    assignment: member.assignment,
    membership: memberIdentity(member.membership),
    account: { ...member.account, imageUrl: member.imageUrl },
    rank: rankByMembership.get(member.membership.id) ?? null,
    onLeaveUntil: leave.get(member.membership.id) ?? null
  }));

  return { ...department, members: membersWithRank, ranks };
}

function sanitizeDepartment<T extends typeof schema.departments.$inferSelect>(department: T): T {
  return { ...department, settings: stripDeprecatedDepartmentSettings(department.settings) };
}

function sanitizeDepartmentDetail(
  department: Awaited<ReturnType<typeof getDepartmentDetail>>,
  subject: PermissionSubject
) {
  return {
    ...department,
    settings: stripDeprecatedDepartmentSettings(department.settings),
    // Per-department capabilities for the current viewer (staff- or rank-derived).
    viewer: {
      canManage: canManageDepartment(subject, "cms.departments.manage", department.id),
      canArchive: hasCommunityPermission(subject, "cms.departments.manage"),
      canManageMembers: canManageDepartment(subject, "cms.members.manage", department.id),
      canManageRanks: canManageDepartment(subject, "cms.ranks.manage", department.id)
    }
  };
}

/**
 * Drop settings keys that earlier tasks parked on the department but that real
 * features have since superseded: `cadPermissions` (CAD perms moved to ranks),
 * and `documents`/`applications` (now first-class community resources). Applied
 * on read and write so stale dev data never leaks back out or gets re-persisted.
 */
function stripDeprecatedDepartmentSettings(settings: Record<string, unknown>) {
  const {
    cadPermissions: _cadPermissions,
    documents: _documents,
    applications: _applications,
    ...safeSettings
  } = settings;
  return safeSettings;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ensureDepartment(tx: DbExecutor, ref: string) {
  // Resolve by id when given a UUID, otherwise by URL slug.
  const department = await tx.query.departments.findFirst({
    where: and(
      UUID_PATTERN.test(ref) ? eq(schema.departments.id, ref) : eq(schema.departments.slug, ref),
      isNull(schema.departments.archivedAt)
    )
  });

  if (!department) {
    throw notFound("Department was not found");
  }

  return department;
}

async function ensureMember(tx: DbExecutor, membershipId: string) {
  const membership = await lockMembership(tx, membershipId);

  if (!membership) {
    throw notFound("Member was not found");
  }

  return membership;
}

async function ensureActiveMember(tx: DbExecutor, membershipId: string) {
  const membership = await ensureMember(tx, membershipId);
  if (membership.status !== "active") {
    throw blocked("Only active members can be assigned to departments");
  }

  return membership;
}

async function recordDepartmentAudit(
  tx: Pick<typeof db, "insert">,
  input: {
    actorAccountId: string;
    departmentId: string;
    action: AuditActionType;
    reason?: string;
    metadata?: Record<string, unknown>;
  }
) {
  await tx.insert(schema.auditLogs).values({
    actorAccountId: input.actorAccountId,
    area: "department",
    action: input.action,
    objectType: "department",
    objectId: input.departmentId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? {}
  });
}

function parseCreateDepartmentBody(body: unknown) {
  const value = parseObject(body) as DepartmentBody;
  const settings = optionalRecord(value.settings, "settings") ?? {};

  return {
    name: requiredString(value.name, "name", 2, 120),
    shortName: requiredString(value.shortName, "shortName", 1, 24),
    callsignFormat: parseCallsignFormat(value.callsignFormat),
    iconUrl: optionalUploadedImage(value.iconUrl, "iconUrl"),
    color: optionalNullableHexColor(value.color, "color"),
    description: optionalNullableString(value.description, "description", 1000),
    settings: stripDeprecatedDepartmentSettings(settings)
  };
}

function parseUpdateDepartmentBody(body: unknown) {
  const value = parseObject(body) as DepartmentBody;
  const values: Partial<typeof schema.departments.$inferInsert> = {};
  const changedFields: string[] = [];

  assignOptional(values, changedFields, "name", optionalString(value.name, "name", 120, 2));
  assignOptional(values, changedFields, "shortName", optionalString(value.shortName, "shortName", 24, 1));
  if (value.callsignFormat !== undefined) {
    values.callsignFormat = parseCallsignFormat(value.callsignFormat);
    changedFields.push("callsignFormat");
  }
  assignOptional(values, changedFields, "iconUrl", optionalUploadedImage(value.iconUrl, "iconUrl"));
  // Every department has a colour, so null leaves it as it is.
  assignOptional(values, changedFields, "color", optionalNullableHexColor(value.color, "color") ?? undefined);
  assignOptional(values, changedFields, "description", optionalNullableString(value.description, "description", 1000));

  const settings = optionalRecord(value.settings, "settings");
  if (settings !== undefined) {
    values.settings = stripDeprecatedDepartmentSettings(settings);
    changedFields.push("settings");
  }

  return { values, changedFields };
}

function parseAssignmentBody(body: unknown) {
  if (body === undefined) {
    return {};
  }

  const value = parseObject(body) as AssignmentBody;
  return { reason: optionalString(value.reason, "reason", 500) };
}

function parseObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object");
  }

  return body as Record<string, unknown>;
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

/** Whether a department slug is already taken within the community. */
async function deptSlugTaken(slug: string, excludeId?: string) {
  const existing = await db.query.departments.findFirst({
    where: and(
      eq(schema.departments.slug, slug),
      excludeId ? ne(schema.departments.id, excludeId) : undefined
    )
  });
  return Boolean(existing);
}

const CALLSIGN_FORMAT_PATTERN = /^[A-Za-z0-9 _/-]+$/;

/**
 * Validate a callsign template like "5L-NNN". Each uppercase `N` is an
 * assignable digit slot; all other characters are literal. Empty clears it.
 */
function parseCallsignFormat(value: unknown) {
  const parsed = optionalNullableString(value, "callsignFormat", 32);
  if (parsed === undefined) return undefined;
  if (parsed === null || parsed === "") return null;

  const normalized = parsed.toUpperCase();
  if (!CALLSIGN_FORMAT_PATTERN.test(normalized)) {
    throw validationError("callsignFormat may only contain letters, numbers, spaces, and - _ /");
  }
  if (!normalized.includes("N")) {
    throw validationError("callsignFormat must include at least one 'N' digit slot, e.g. 5L-NNN");
  }
  return normalized;
}

/** True when a callsign fits the template (each `N` a digit, other chars literal). */
function callsignMatchesFormat(callsign: string, format: string) {
  if (callsign.length !== format.length) return false;
  for (let i = 0; i < format.length; i++) {
    const f = format[i];
    const c = callsign[i];
    if (f === "N") {
      if (c < "0" || c > "9") return false;
    } else if (c !== f) {
      return false;
    }
  }
  return true;
}

function parseCallsign(value: unknown, format: string | null) {
  if (value === null) return null;
  if (value === undefined) {
    throw validationError("callsign is required");
  }
  if (typeof value !== "string") {
    throw validationError("callsign must be a string");
  }

  const trimmed = value.trim().toUpperCase();
  if (trimmed === "") return null;

  if (!format) {
    throw validationError("Set a callsign format on the department before assigning callsigns");
  }
  if (!callsignMatchesFormat(trimmed, format)) {
    throw validationError(`Callsign must match the format ${format} (N = a digit)`);
  }
  return trimmed;
}

function optionalRecord(value: unknown, field: string) {
  if (value === undefined) {
    return undefined;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw validationError(`${field} must be an object`);
  }

  return value as Record<string, unknown>;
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

function pickDepartmentFields(
  department: typeof schema.departments.$inferSelect,
  fields: readonly string[]
) {
  return Object.fromEntries(fields.map((field) => [field, department[field as keyof typeof department]]));
}
