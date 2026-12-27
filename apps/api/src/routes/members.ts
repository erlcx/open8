import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission, isCommunityOwner } from "@open8/permissions";
import type { AuditActionType, MemberStatus } from "@open8/types";

import {
  getCommunityAccess,
  memberIdentity,
  requireCommunity,
  type CommunityAccess
} from "../lib/access";
import { accessChanged } from "../lib/access-changed";
import { loadAuthority, lockMembership } from "../lib/authority";
import { endMemberDuty } from "../lib/cad-duty";
import { notifyMemberEvent } from "../lib/discord-notify";
import { uniqueSlug } from "../lib/slug";
import { requireRequestContext } from "../lib/context";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { triggerMemberSync } from "../lib/discord-sync";
import { isUuid } from "../lib/parse";
import { publishDispatchSnapshot } from "./cad-dispatch";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface MemberParams {
  membershipId: string;
}

interface MemberListQuery {
  status?: string;
  search?: string;
}

interface InviteBody {
  accountId?: unknown;
  robloxUsername?: unknown;
  notes?: unknown;
  reason?: unknown;
  applicationHistory?: unknown;
}

interface StatusBody {
  reason?: unknown;
}

interface NotesBody {
  notes?: unknown;
  reason?: unknown;
}

const memberStatuses = new Set<MemberStatus>(["active", "suspended", "removed", "banned"]);
const terminalStatuses = new Set<MemberStatus>(["removed", "banned"]);

export async function registerMemberRoutes(app: FastifyInstance) {
  app.get(
    "/v1/members",
    async (request: FastifyRequest<{ Querystring: MemberListQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.members.read")) {
        throw forbidden();
      }

      const status = parseOptionalStatus(request.query.status);
      const search = parseOptionalQueryString(request.query.search, "search", 120);
      const filters = [
        status ? eq(schema.communityMemberships.status, status) : undefined,
        search
          ? or(
              ilike(schema.communityMemberships.displayName, `%${search}%`),
              ilike(schema.communityMemberships.robloxUsername, `%${search}%`),
              ilike(schema.platformAccounts.displayName, `%${search}%`),
              ilike(schema.platformAccounts.robloxUsername, `%${search}%`)
            )
          : undefined
      ].filter(Boolean);

      const rows = await db
        .select({
          membership: schema.communityMemberships,
          account: schema.platformAccounts,
          imageUrl: schema.user.image
        })
        .from(schema.communityMemberships)
        .innerJoin(
          schema.platformAccounts,
          eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
        )
        .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
        .where(and(...filters))
        .orderBy(desc(schema.communityMemberships.createdAt));

      const membershipIds = rows.map((row) => row.membership.id);
      const departments = await getMemberDepartments(membershipIds);

      return {
        members: rows.map((row) => ({
          ...withoutOwnNotes(
            access,
            serializeMemberSummary(row.membership, row.account, row.imageUrl)
          ),
          departments: departments.get(row.membership.id) ?? []
        }))
      };
    }
  );

  app.post(
    "/v1/members/invite",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const input = parseInviteBody(request.body);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.members.manage")) {
        throw forbidden();
      }

      const account = await findInviteAccount(input);
      if (!account) {
        throw notFound(
          `${input.robloxUsername ?? "This person"} hasn't signed in to this site yet. Send them the link, then add them here.`
        );
      }

      const existing = await db.query.communityMemberships.findFirst({
        where: eq(schema.communityMemberships.accountId, account.id)
      });

      if (existing) {
        if (terminalStatuses.has(existing.status)) {
          throw blocked("This member must be restored before they can be invited again");
        }

        throw conflict("This account is already a member of the community");
      }

      const slug = await uniqueSlug(
        account.displayName ?? account.robloxUsername ?? "member",
        (candidate) => memberSlugTaken(candidate)
      );

      const membership = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.communityMemberships)
          .values({
            accountId: account.id,
            slug,
            status: "active",
            joinedAt: new Date(),
            displayName: null,
            robloxUserId: account.robloxUserId,
            robloxUsername: account.robloxUsername,
            notes: input.notes ?? null,
            applicationHistory: input.applicationHistory
          })
          .returning();

        await recordMemberAction(tx, {
          membershipId: created.id,
          actorAccountId: context.account.id,
          action: "member.invited",
          reason: input.reason,
          metadata: { targetAccountId: account.id }
        });

        return created;
      });

      triggerMemberSync(membership.id, request.log);
      await accessChanged("member.invited", request.log);
      notifyMemberEvent(
        access.community,
        {
          action: "member.invited",
          memberName: account.displayName ?? account.robloxUsername ?? "A member",
          actorAccountId: context.account.id
        },
        request.log
      );
      return { member: serializeMemberSummary(membership, account) };
    }
  );

  // Self-service join for a `public` community — anyone signed in becomes an
  // active member instantly. `private` and `application` reject this
  // (they join by invite or by application review).
  app.post(
    "/v1/join",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);

      const community = await requireCommunity();
      if (community.accessMode !== "public") {
        throw forbidden("This community isn't open to join");
      }

      const existing = await db.query.communityMemberships.findFirst({
        where: eq(schema.communityMemberships.accountId, context.account.id)
      });
      if (existing) {
        if (existing.status === "active") {
          throw conflict("You're already a member of this community");
        }
        throw blocked("You can't join this community");
      }

      const slug = await uniqueSlug(
        context.account.displayName ?? context.account.robloxUsername ?? "member",
        (candidate) => memberSlugTaken(candidate)
      );

      const membership = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.communityMemberships)
          .values({
            accountId: context.account.id,
            slug,
            status: "active",
            joinedAt: new Date(),
            displayName: null,
            robloxUserId: context.account.robloxUserId,
            robloxUsername: context.account.robloxUsername
          })
          .returning();

        await recordMemberAction(tx, {
          membershipId: created.id,
          actorAccountId: context.account.id,
          action: "member.joined",
          metadata: { accessMode: community.accessMode }
        });

        return created;
      });

      triggerMemberSync(membership.id, request.log);
      await accessChanged("member.joined", request.log);
      notifyMemberEvent(
        community,
        {
          action: "member.joined",
          memberName:
            context.account.displayName ?? context.account.robloxUsername ?? "A member",
          actorAccountId: context.account.id
        },
        request.log
      );
      return { member: serializeMemberSummary(membership, context.account) };
    }
  );

  app.get(
    "/v1/members/:membershipId",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.members.read")) {
        throw forbidden();
      }

      const member = await getMemberDetail(request.params.membershipId);
      return { member: withoutOwnNotes(access, member) };
    }
  );

  app.get(
    "/v1/members/:membershipId/history",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.members.read")) {
        throw forbidden();
      }

      await ensureMemberInCommunity(request.params.membershipId);

      const history = await db
        .select({
          entry: schema.memberHistory,
          actor: {
            id: schema.platformAccounts.id,
            displayName: schema.platformAccounts.displayName
          }
        })
        .from(schema.memberHistory)
        .leftJoin(schema.platformAccounts, eq(schema.memberHistory.actorAccountId, schema.platformAccounts.id))
        .where(
          and(
            eq(schema.memberHistory.membershipId, request.params.membershipId),
            canReadNotes(access, request.params.membershipId)
              ? undefined
              : ne(schema.memberHistory.action, "member.notes_updated")
          )
        )
        .orderBy(desc(schema.memberHistory.createdAt));

      return { history: history.map((row) => ({ ...row.entry, actor: row.actor })) };
    }
  );

  app.post(
    "/v1/members/:membershipId/suspend",
    async (request: FastifyRequest<{ Params: MemberParams }>) =>
      updateMemberStatus(request, "suspended", "member.suspended")
  );
  app.post(
    "/v1/members/:membershipId/remove",
    async (request: FastifyRequest<{ Params: MemberParams }>) =>
      updateMemberStatus(request, "removed", "member.removed")
  );
  app.post(
    "/v1/members/:membershipId/ban",
    async (request: FastifyRequest<{ Params: MemberParams }>) =>
      updateMemberStatus(request, "banned", "member.banned")
  );
  app.post(
    "/v1/members/:membershipId/restore",
    async (request: FastifyRequest<{ Params: MemberParams }>) =>
      updateMemberStatus(request, "active", "member.restored")
  );

  app.patch(
    "/v1/members/:membershipId/notes",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const context = await requireRequestContext(request);
      const input = parseNotesBody(request.body);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.members.manage")) {
        throw forbidden();
      }

      const current = await ensureMemberInCommunity(request.params.membershipId);
      if (!canReadNotes(access, current.id)) {
        throw forbidden("You can't change the staff notes about yourself.");
      }
      const [membership] = await db
        .update(schema.communityMemberships)
        .set({ notes: input.notes, updatedAt: new Date() })
        .where(eq(schema.communityMemberships.id, current.id))
        .returning();

      await recordMemberAction(db, {
        membershipId: membership.id,
        actorAccountId: context.account.id,
        action: "member.notes_updated",
        reason: input.reason,
        metadata: { previousNotes: current.notes, nextNotes: membership.notes }
      });

      return { member: { ...memberIdentity(membership), notes: membership.notes } };
    }
  );
}

async function updateMemberStatus(
  request: FastifyRequest<{ Params: MemberParams }>,
  status: MemberStatus,
  action: AuditActionType
) {
  const context = await requireRequestContext(request);
  const input = parseStatusBody(request.body);
  const access = await getCommunityAccess(context);

  const membership = await applyMemberStatusChange(
    access,
    request.log,
    request.params.membershipId,
    status,
    action,
    input.reason
  );

  return { member: memberIdentity(membership) };
}

/**
 * Change a member's status ({@link changeMemberStatus}), then resync Discord roles and
 * notify. Shared by the member routes and the bot's internal Discord routes; the actor
 * is `access`'s member.
 */
export async function applyMemberStatusChange(
  access: CommunityAccess,
  log: FastifyBaseLogger,
  membershipId: string,
  status: MemberStatus,
  action: AuditActionType,
  reason?: string
) {
  const { membership, unitsEnded } = await db.transaction((tx) =>
    changeMemberStatus(tx, access, membershipId, status, action, reason)
  );

  // Status drives whether the member keeps their mapped Discord roles — resync.
  triggerMemberSync(membership.id, log);
  await accessChanged(action, log);
  if (unitsEnded > 0) await publishDispatchSnapshot();
  notifyMemberEvent(
    access.community,
    {
      action,
      memberName: membership.displayName ?? membership.robloxUsername ?? "A member",
      actorAccountId: access.membership.accountId,
      reason
    },
    log
  );

  return membership;
}

/**
 * Suspend, remove, ban, or bring back a member, with the guards every way of doing it
 * shares: permission, owner protection, seniority, and which changes are allowed.
 */
export async function changeMemberStatus(
  tx: Tx,
  access: CommunityAccess,
  membershipId: string,
  status: MemberStatus,
  action: AuditActionType,
  reason?: string
) {
  if (!hasCommunityPermission(access.subject, "cms.members.manage")) {
    throw forbidden();
  }

  const actorAccountId = access.membership.accountId;
  const current = await lockMembership(tx, membershipId);

  if (!current) {
    throw notFound("Member was not found");
  }

  if (current.accountId === access.community.ownerAccountId) {
    throw forbidden("The community owner's membership can't be changed. Transfer ownership first.");
  }

  const authority = await loadAuthority(tx, access, "cms.members.manage", null);
  await authority.assertOutranks(current);

  validateStatusTransition(current.status, status, action);

  const now = new Date();
  const [membership] = await tx
    .update(schema.communityMemberships)
    .set({
      status,
      joinedAt: status === "active" && current.joinedAt === null ? now : current.joinedAt,
      removedAt: status === "removed" || status === "banned" ? now : null,
      removedByAccountId: status === "removed" || status === "banned" ? actorAccountId : null,
      updatedAt: now
    })
    .where(eq(schema.communityMemberships.id, current.id))
    .returning();

  await recordMemberAction(tx, {
    membershipId: membership.id,
    actorAccountId,
    action,
    reason,
    metadata: { previousStatus: current.status, nextStatus: membership.status }
  });

  const unitsEnded =
    status === "active" ? 0 : await endMemberDuty(tx, membership.id, actorAccountId);

  return { membership, unitsEnded };
}

function validateStatusTransition(current: MemberStatus, next: MemberStatus, action: AuditActionType) {
  if (current === next && action !== "member.restored") {
    throw conflict(`Member is already ${next}`);
  }

  if (
    action === "member.restored" &&
    current !== "suspended" &&
    current !== "removed" &&
    current !== "banned"
  ) {
    throw blocked("Only suspended, removed, or banned members can be restored");
  }

  // A ban is only lifted by an explicit unban (restore to active) — a banned
  // member can't be quietly moved sideways into suspended/removed.
  if (current === "banned" && action !== "member.banned" && action !== "member.restored") {
    throw blocked("A banned member has to be unbanned before any other status change");
  }
}

/** Staff notes aren't for the person they're about, whatever that person may do. */
function canReadNotes(access: CommunityAccess, membershipId: string) {
  return membershipId !== access.membership.id || isCommunityOwner(access.subject);
}

function withoutOwnNotes<T extends { id: string; notes: string | null }>(
  access: CommunityAccess,
  member: T
) {
  return canReadNotes(access, member.id) ? member : { ...member, notes: null };
}

/** Match a membership by id when given a UUID, otherwise by its URL slug. */
function membershipRefFilter(ref: string) {
  return isUuid(ref)
    ? eq(schema.communityMemberships.id, ref)
    : eq(schema.communityMemberships.slug, ref);
}

/** Whether a member slug is already taken within the community. */
async function memberSlugTaken(slug: string) {
  const existing = await db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.slug, slug)
  });
  return Boolean(existing);
}

async function getMemberDetail(membershipId: string) {
  const rows = await db
    .select({
      membership: schema.communityMemberships,
      account: schema.platformAccounts,
      imageUrl: schema.user.image
    })
    .from(schema.communityMemberships)
    .innerJoin(schema.platformAccounts, eq(schema.communityMemberships.accountId, schema.platformAccounts.id))
    .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
    .where(membershipRefFilter(membershipId))
    .limit(1);

  if (!rows[0]) {
    throw notFound("Member was not found");
  }

  const membershipKey = rows[0].membership.id;

  const [departments, ranks] = await Promise.all([
    db
      .select({ assignment: schema.memberDepartmentAssignments, department: schema.departments })
      .from(schema.memberDepartmentAssignments)
      .innerJoin(schema.departments, eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id))
      .where(
        and(
          eq(schema.memberDepartmentAssignments.membershipId, membershipKey),
          isNull(schema.memberDepartmentAssignments.removedAt),
          isNull(schema.departments.archivedAt)
        )
      ),
    // All of the member's active ranks — department ranks and the community rank
    // (departmentId null) that places them in the staff hierarchy.
    db
      .select({ assignment: schema.memberRankAssignments, rank: schema.ranks })
      .from(schema.memberRankAssignments)
      .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
      .where(
        and(
          eq(schema.memberRankAssignments.membershipId, membershipKey),
          isNull(schema.memberRankAssignments.removedAt),
          isNull(schema.ranks.archivedAt)
        )
      )
  ]);

  return {
    ...serializeMemberSummary(rows[0].membership, rows[0].account, rows[0].imageUrl),
    departments,
    ranks
  };
}

async function ensureMemberInCommunity(membershipId: string) {
  const membership = await db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.id, membershipId)
  });

  if (!membership) {
    throw notFound("Member was not found");
  }

  return membership;
}

async function findInviteAccount(input: ReturnType<typeof parseInviteBody>) {
  if (input.accountId) {
    if (!isUuid(input.accountId)) return undefined;
    return db.query.platformAccounts.findFirst({
      where: eq(schema.platformAccounts.id, input.accountId)
    });
  }

  if (input.robloxUsername) {
    // Not ILIKE: `_` is common in Roblox names, and there it matches any character.
    return db.query.platformAccounts.findFirst({
      where: eq(
        sql`lower(${schema.platformAccounts.robloxUsername})`,
        input.robloxUsername.toLowerCase()
      )
    });
  }

  throw validationError("accountId or robloxUsername is required");
}

async function recordMemberAction(
  tx: Pick<typeof db, "insert">,
  input: {
    membershipId: string;
    actorAccountId: string;
    action: AuditActionType;
    reason?: string;
    metadata?: Record<string, unknown>;
  }
) {
  await tx.insert(schema.memberHistory).values({
    membershipId: input.membershipId,
    actorAccountId: input.actorAccountId,
    action: input.action,
    reason: input.reason ?? null,
    metadata: input.metadata ?? {}
  });

  await tx.insert(schema.auditLogs).values({
    actorAccountId: input.actorAccountId,
    area: "member",
    action: input.action,
    objectType: "community_membership",
    objectId: input.membershipId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? {}
  });
}

/** Where each member serves: their departments, with their callsign and highest rank there. */
async function getMemberDepartments(membershipIds: string[]) {
  const [assignments, ranks] = await Promise.all([
    db
      .select({
        membershipId: schema.memberDepartmentAssignments.membershipId,
        callsign: schema.memberDepartmentAssignments.callsign,
        id: schema.departments.id,
        name: schema.departments.name,
        shortName: schema.departments.shortName,
        color: schema.departments.color,
        iconUrl: schema.departments.iconUrl
      })
      .from(schema.memberDepartmentAssignments)
      .innerJoin(
        schema.departments,
        eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id)
      )
      .where(
        and(
          inArray(schema.memberDepartmentAssignments.membershipId, membershipIds),
          isNull(schema.memberDepartmentAssignments.removedAt),
          isNull(schema.departments.archivedAt)
        )
      )
      .orderBy(asc(schema.departments.name)),
    db
      .select({
        membershipId: schema.memberRankAssignments.membershipId,
        departmentId: schema.ranks.departmentId,
        name: schema.ranks.name,
        iconUrl: schema.ranks.iconUrl
      })
      .from(schema.memberRankAssignments)
      .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
      .where(
        and(
          inArray(schema.memberRankAssignments.membershipId, membershipIds),
          isNull(schema.memberRankAssignments.removedAt),
          isNull(schema.ranks.archivedAt)
        )
      )
      .orderBy(asc(schema.ranks.position))
  ]);

  const highestRank = new Map<string, { name: string; iconUrl: string | null }>();
  for (const { membershipId, departmentId, ...rank } of ranks) {
    const key = `${membershipId}:${departmentId}`;
    if (!highestRank.has(key)) highestRank.set(key, rank);
  }

  type Assignment = Omit<(typeof assignments)[number], "membershipId">;
  const byMember = new Map<string, (Assignment & { rank: { name: string; iconUrl: string | null } | null })[]>();
  for (const { membershipId, ...assignment } of assignments) {
    const list = byMember.get(membershipId) ?? [];
    list.push({ ...assignment, rank: highestRank.get(`${membershipId}:${assignment.id}`) ?? null });
    byMember.set(membershipId, list);
  }
  return byMember;
}

function serializeMemberSummary(
  membership: typeof schema.communityMemberships.$inferSelect,
  account: typeof schema.platformAccounts.$inferSelect,
  imageUrl: string | null = null
) {
  return {
    ...memberIdentity(membership),
    notes: membership.notes,
    certifications: membership.certifications,
    infractions: membership.infractions,
    activity: membership.activity,
    applicationHistory: membership.applicationHistory,
    removedAt: membership.removedAt,
    removedByAccountId: membership.removedByAccountId,
    createdAt: membership.createdAt,
    updatedAt: membership.updatedAt,
    account: {
      id: account.id,
      displayName: account.displayName,
      robloxUserId: account.robloxUserId,
      robloxUsername: account.robloxUsername,
      discordUserId: account.discordUserId,
      discordUsername: account.discordUsername,
      imageUrl
    }
  };
}

function parseInviteBody(body: unknown) {
  const value = parseObject(body) as InviteBody;

  return {
    accountId: optionalString(value.accountId, "accountId", 36, 36),
    robloxUsername: optionalString(value.robloxUsername, "robloxUsername", 80),
    notes: optionalNullableString(value.notes, "notes", 5000),
    reason: optionalString(value.reason, "reason", 500),
    applicationHistory: optionalRecordArray(value.applicationHistory, "applicationHistory") ?? []
  };
}

function parseStatusBody(body: unknown) {
  if (body === undefined) {
    return {};
  }

  const value = parseObject(body) as StatusBody;
  return { reason: optionalString(value.reason, "reason", 500) };
}

function parseNotesBody(body: unknown) {
  const value = parseObject(body) as NotesBody;
  return {
    notes: requiredNullableString(value.notes, "notes", 5000),
    reason: optionalString(value.reason, "reason", 500)
  };
}

function parseObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object");
  }

  return body as Record<string, unknown>;
}

function parseOptionalStatus(value: unknown) {
  const status = parseOptionalQueryString(value, "status", 40);
  if (status === undefined) {
    return undefined;
  }

  if (!memberStatuses.has(status as MemberStatus)) {
    throw validationError("status must be active, suspended, removed, or banned");
  }

  return status as MemberStatus;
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

function requiredNullableString(value: unknown, field: string, maxLength: number) {
  if (value === undefined) {
    throw validationError(`${field} is required`);
  }

  return optionalNullableString(value, field, maxLength) ?? null;
}

function optionalRecordArray(value: unknown, field: string) {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    throw validationError(`${field} must be an array of objects`);
  }

  return value as Record<string, unknown>[];
}
