import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import {
  announcementStatuses,
  announcementVisibilities,
  type AnnouncementStatus,
  type AnnouncementVisibility
} from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { notifyAnnouncementPublished } from "../lib/discord-notify";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound, validationError } from "../lib/errors";
import { isUuid, parseObject, requireUuid, requiredString } from "../lib/parse";
import { uniqueSlug } from "../lib/slug";

type Announcement = typeof schema.announcements.$inferSelect;

interface AnnouncementParams {
  announcementRef: string;
}

const MAX_BODY = 100_000;

/** The active departments and ranks a member belongs to (drives read visibility). */
interface MemberAudience {
  departmentIds: string[];
  rankIds: string[];
}

interface AccountRef {
  id: string;
  displayName: string;
  robloxUserId: string | null;
  robloxUsername: string | null;
  imageUrl: string | null;
}

export async function registerAnnouncementRoutes(app: FastifyInstance) {
  app.get(
    "/v1/announcements",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const audience = canReadAllAnnouncements(access)
        ? null
        : await loadMemberAudience(access.membership.id);

      const rows = await db
        .select()
        .from(schema.announcements)
        .where(isNull(schema.announcements.archivedAt))
        // Pinned first, then most recently published (drafts sort by creation).
        .orderBy(
          desc(schema.announcements.pinned),
          desc(sql`coalesce(${schema.announcements.publishedAt}, ${schema.announcements.createdAt})`)
        );

      const visible = rows.filter((announcement) => canReadAnnouncement(audience, announcement));
      const authors = await resolveAccountRefs([
        ...visible.map((announcement) => announcement.createdByAccountId),
        ...visible.map((announcement) => announcement.updatedByAccountId)
      ]);

      return {
        announcements: visible.map((announcement) => serializeListItem(announcement, authors)),
        canManage: canManageAnnouncements(access)
      };
    }
  );

  // Lightweight department + rank references for the editor's targeting pickers.
  // Self-contained (gated on manage) so it doesn't depend on the departments/
  // ranks endpoints, which an announcements manager may not be permitted to call.
  app.get(
    "/v1/announcements/audience-options",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireAnnouncementsManage(access);

      const [departments, ranks] = await Promise.all([
        db
          .select({
            id: schema.departments.id,
            name: schema.departments.name,
            shortName: schema.departments.shortName,
            color: schema.departments.color,
            iconUrl: schema.departments.iconUrl
          })
          .from(schema.departments)
          .where(isNull(schema.departments.archivedAt))
          .orderBy(asc(schema.departments.name)),
        db
          .select({
            id: schema.ranks.id,
            name: schema.ranks.name,
            iconUrl: schema.ranks.iconUrl,
            departmentId: schema.ranks.departmentId
          })
          .from(schema.ranks)
          .where(
            and(
              isNull(schema.ranks.archivedAt),
              // The two system ranks aren't targetable: "everyone" equals members
              // visibility, and "owner" is the implicit top of the ladder.
              isNull(schema.ranks.systemKey)
            )
          )
          .orderBy(asc(schema.ranks.departmentId), asc(schema.ranks.position), asc(schema.ranks.name))
      ]);

      const departmentName = new Map(departments.map((department) => [department.id, department.name]));
      return {
        departments,
        ranks: ranks.map((rank) => ({
          ...rank,
          departmentName: rank.departmentId ? departmentName.get(rank.departmentId) ?? null : null
        }))
      };
    }
  );

  app.post(
    "/v1/announcements",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireAnnouncementsManage(access);

      const input = await parseAnnouncementBody(request.body, { requireTitle: true });

      const announcement = await db.transaction(async (tx) => {
        const slug = await uniqueSlug(input.title!, (candidate) =>
          slugTaken(tx, candidate)
        );

        const status = input.status ?? "draft";
        const [created] = await tx
          .insert(schema.announcements)
          .values({
            title: input.title!,
            slug,
            summary: input.summary ?? null,
            body: input.body ?? "",
            status,
            pinned: input.pinned ?? false,
            // Stamp the publish date the moment it goes live on creation.
            publishedAt: status === "published" ? new Date() : null,
            visibility: input.visibility ?? "members",
            departmentId: input.departmentId ?? null,
            visibleRankIds: input.visibleRankIds ?? [],
            createdByAccountId: context.account.id,
            updatedByAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "announcement",
          action: "announcement.created",
          objectType: "announcement",
          objectId: created.id,
          metadata: { announcement: created }
        });

        return created;
      });

      if (announcement.status === "published") {
        notifyAnnouncementPublished(access.community, announcement, request.log);
      }

      return { announcement: await serializeDetail(access, announcement) };
    }
  );

  app.get(
    "/v1/announcements/:announcementRef",
    async (request: FastifyRequest<{ Params: AnnouncementParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const announcement = await ensureAnnouncement(request.params.announcementRef);
      await requireAnnouncementRead(access, announcement);

      return { announcement: await serializeDetail(access, announcement) };
    }
  );

  app.patch(
    "/v1/announcements/:announcementRef",
    async (request: FastifyRequest<{ Params: AnnouncementParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireAnnouncementsManage(access);
      const current = await ensureAnnouncement(request.params.announcementRef);

      const input = await parseAnnouncementBody(request.body, {
        requireTitle: false,
        current
      });
      if (input.changedFields.length === 0) {
        throw validationError("At least one field must be provided");
      }

      const patch: Partial<typeof schema.announcements.$inferInsert> = {
        updatedAt: new Date(),
        updatedByAccountId: context.account.id
      };
      if (input.title !== undefined) {
        patch.title = input.title;
        if (input.title !== current.title) {
          patch.slug = await uniqueSlug(input.title, (candidate) =>
            slugTaken(db, candidate, current.id)
          );
        }
      }
      if (input.summaryProvided) patch.summary = input.summary ?? null;
      if (input.body !== undefined) patch.body = input.body;
      if (input.status !== undefined) patch.status = input.status;
      if (input.pinned !== undefined) patch.pinned = input.pinned;
      if (input.visibility !== undefined) patch.visibility = input.visibility;
      if (input.departmentProvided) patch.departmentId = input.departmentId ?? null;
      if (input.visibleRankIdsProvided) patch.visibleRankIds = input.visibleRankIds ?? [];

      // Stamp the first-publish date the moment it transitions to published.
      if (input.status === "published" && current.publishedAt === null) {
        patch.publishedAt = new Date();
      }

      const announcement = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.announcements)
          .set(patch)
          .where(eq(schema.announcements.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "announcement",
          action: "announcement.updated",
          objectType: "announcement",
          objectId: updated.id,
          metadata: { changedFields: input.changedFields, previous: current, next: updated }
        });

        return updated;
      });

      // Broadcast on the first publish only — edits and re-publishes stay quiet.
      if (patch.publishedAt) {
        notifyAnnouncementPublished(access.community, announcement, request.log);
      }

      return { announcement: await serializeDetail(access, announcement) };
    }
  );

  app.delete(
    "/v1/announcements/:announcementRef",
    async (request: FastifyRequest<{ Params: AnnouncementParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireAnnouncementsManage(access);
      const current = await ensureAnnouncement(request.params.announcementRef);

      await db.transaction(async (tx) => {
        await tx
          .update(schema.announcements)
          .set({
            archivedAt: new Date(),
            archivedByAccountId: context.account.id,
            updatedAt: new Date()
          })
          .where(eq(schema.announcements.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "announcement",
          action: "announcement.archived",
          objectType: "announcement",
          objectId: current.id,
          metadata: { announcement: current }
        });
      });

      return { ok: true };
    }
  );
}

// === access ================================================================

function canManageAnnouncements(access: CommunityAccess) {
  return hasCommunityPermission(access.subject, "cms.announcements.manage");
}

/** Staff who may read every announcement, including drafts and staff-only ones. */
function canReadAllAnnouncements(access: CommunityAccess) {
  return canManageAnnouncements(access) || hasCommunityPermission(access.subject, "cms.announcements.read");
}

function requireAnnouncementsManage(access: CommunityAccess) {
  if (!canManageAnnouncements(access)) {
    throw forbidden();
  }
}

async function requireAnnouncementRead(access: CommunityAccess, announcement: Announcement) {
  const audience = canReadAllAnnouncements(access)
    ? null
    : await loadMemberAudience(access.membership.id);
  if (!canReadAnnouncement(audience, announcement)) {
    // The same answer as for one that doesn't exist, so titles can't be guessed.
    throw notFound("Announcement was not found");
  }
}

/**
 * Whether the caller may read `announcement`. Staff (manage/read or the owner)
 * see everything; otherwise only published announcements whose single audience
 * rule matches the member's departments/ranks. `audience` is null for staff.
 */
function canReadAnnouncement(audience: MemberAudience | null, announcement: Announcement) {
  if (audience === null) {
    return true;
  }
  if (announcement.status !== "published") {
    return false;
  }
  switch (announcement.visibility) {
    case "members":
      return true;
    case "department":
      return (
        announcement.departmentId !== null && audience.departmentIds.includes(announcement.departmentId)
      );
    case "rank":
      return announcement.visibleRankIds.some((id) => audience.rankIds.includes(id));
    case "staff":
      return false;
    default:
      return false;
  }
}

/** Load the caller's active department and rank ids for visibility checks. */
async function loadMemberAudience(membershipId: string): Promise<MemberAudience> {
  const [departments, ranks] = await Promise.all([
    db
      .select({ departmentId: schema.memberDepartmentAssignments.departmentId })
      .from(schema.memberDepartmentAssignments)
      .where(
        and(
          eq(schema.memberDepartmentAssignments.membershipId, membershipId),
          isNull(schema.memberDepartmentAssignments.removedAt)
        )
      ),
    db
      .select({ rankId: schema.memberRankAssignments.rankId })
      .from(schema.memberRankAssignments)
      .where(
        and(
          eq(schema.memberRankAssignments.membershipId, membershipId),
          isNull(schema.memberRankAssignments.removedAt)
        )
      )
  ]);

  return {
    departmentIds: departments.map((row) => row.departmentId),
    rankIds: ranks.map((row) => row.rankId)
  };
}

// === loading + serialization ===============================================

async function ensureAnnouncement(ref: string): Promise<Announcement> {
  const announcement = await db.query.announcements.findFirst({
    where: isUuid(ref) ? eq(schema.announcements.id, ref) : eq(schema.announcements.slug, ref)
  });
  if (!announcement || announcement.archivedAt) {
    throw notFound("Announcement was not found");
  }
  return announcement;
}

/** List-row shape: everything but the (potentially large) body. */
function serializeListItem(announcement: Announcement, authors: Map<string, AccountRef>) {
  const { body: _body, ...rest } = announcement;
  return {
    ...rest,
    createdBy: refFor(announcement.createdByAccountId, authors),
    updatedBy: refFor(announcement.updatedByAccountId, authors)
  };
}

async function serializeDetail(access: CommunityAccess, announcement: Announcement) {
  const refs = await resolveAccountRefs([
    announcement.createdByAccountId,
    announcement.updatedByAccountId
  ]);
  return {
    ...announcement,
    createdBy: refFor(announcement.createdByAccountId, refs),
    updatedBy: refFor(announcement.updatedByAccountId, refs),
    canManage: canManageAnnouncements(access)
  };
}

function refFor(accountId: string | null, refs: Map<string, AccountRef>) {
  return accountId ? refs.get(accountId) ?? null : null;
}

async function resolveAccountRefs(ids: (string | null)[]): Promise<Map<string, AccountRef>> {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  if (unique.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ account: schema.platformAccounts, imageUrl: schema.user.image })
    .from(schema.platformAccounts)
    .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
    .where(inArray(schema.platformAccounts.id, unique));

  return new Map(
    rows.map((row) => [
      row.account.id,
      {
        id: row.account.id,
        displayName: row.account.displayName,
        robloxUserId: row.account.robloxUserId,
        robloxUsername: row.account.robloxUsername,
        imageUrl: row.imageUrl ?? null
      }
    ])
  );
}

async function slugTaken(tx: DbExecutor, slug: string, excludeId?: string) {
  const existing = await tx.query.announcements.findFirst({
    where: eq(schema.announcements.slug, slug)
  });
  return existing ? existing.id !== excludeId : false;
}

// === request body parsing ==================================================

interface AnnouncementBody {
  title?: string;
  summary?: string | null;
  summaryProvided: boolean;
  body?: string;
  status?: AnnouncementStatus;
  pinned?: boolean;
  visibility?: AnnouncementVisibility;
  departmentId?: string | null;
  departmentProvided: boolean;
  visibleRankIds?: string[];
  visibleRankIdsProvided: boolean;
  changedFields: string[];
}

/**
 * Parse and validate a create/update body. The audience rule is cross-field:
 * `department` visibility requires a real `departmentId`; `rank` visibility
 * requires a non-empty set of real rank ids; `members`/`staff` clear both.
 * On update, validation uses the effective visibility (provided or current).
 */
async function parseAnnouncementBody(
  raw: unknown,
  options: { requireTitle: boolean; current?: Announcement }
): Promise<AnnouncementBody> {
  const value = parseObject(raw);
  const changedFields: string[] = [];

  let title: string | undefined;
  if (options.requireTitle || value.title !== undefined) {
    title = requiredString(value.title, "title", 1, 200);
    changedFields.push("title");
  }

  let summary: string | null | undefined;
  const summaryProvided = value.summary !== undefined;
  if (summaryProvided) {
    summary = parseSummary(value.summary);
    changedFields.push("summary");
  }

  let body: string | undefined;
  if (value.body !== undefined) {
    body = parseBody(value.body);
    changedFields.push("body");
  }

  let status: AnnouncementStatus | undefined;
  if (value.status !== undefined) {
    status = parseStatus(value.status);
    changedFields.push("status");
  }

  let pinned: boolean | undefined;
  if (value.pinned !== undefined) {
    pinned = parseBoolean(value.pinned, "pinned");
    changedFields.push("pinned");
  }

  let visibility: AnnouncementVisibility | undefined;
  if (value.visibility !== undefined) {
    visibility = parseVisibility(value.visibility);
    changedFields.push("visibility");
  }

  const departmentInput =
    value.departmentId !== undefined ? optionalDepartmentId(value.departmentId) : undefined;
  if (value.departmentId !== undefined) changedFields.push("departmentId");

  const rankInput = value.visibleRankIds !== undefined ? parseRankIds(value.visibleRankIds) : undefined;
  if (value.visibleRankIds !== undefined) changedFields.push("visibleRankIds");

  // Resolve the stored scoping purely from the effective audience rule, so the
  // persisted department/ranks always match the visibility: `department` keeps a
  // validated department and no ranks, `rank` keeps validated ranks and no
  // department, `members`/`staff` keep neither.
  const effectiveVisibility = visibility ?? options.current?.visibility ?? "members";
  let departmentId: string | null = null;
  let visibleRankIds: string[] = [];

  if (effectiveVisibility === "department") {
    const effective = departmentInput !== undefined ? departmentInput : options.current?.departmentId ?? null;
    if (!effective) {
      throw validationError("A target department is required for department visibility");
    }
    await ensureDepartmentExists(effective);
    departmentId = effective;
  } else if (effectiveVisibility === "rank") {
    const effective = rankInput !== undefined ? rankInput : options.current?.visibleRankIds ?? [];
    if (effective.length === 0) {
      throw validationError("At least one rank is required for rank visibility");
    }
    await ensureRanksExist(effective);
    visibleRankIds = effective;
  }

  // Persist the scoping whenever the visibility changed (re-normalized above) or
  // the field itself was sent.
  const writeDepartment = visibility !== undefined || departmentInput !== undefined;
  const writeRanks = visibility !== undefined || rankInput !== undefined;

  return {
    title,
    summary,
    summaryProvided,
    body,
    status,
    pinned,
    visibility,
    departmentId,
    departmentProvided: writeDepartment,
    visibleRankIds,
    visibleRankIdsProvided: writeRanks,
    changedFields
  };
}

function parseSummary(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw validationError("summary must be a string");
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > 2000) {
    throw validationError("summary must be at most 2000 characters");
  }
  return trimmed;
}

function parseBody(value: unknown): string {
  if (typeof value !== "string") {
    throw validationError("body must be a string");
  }
  if (value.length > MAX_BODY) {
    throw validationError(`body must be at most ${MAX_BODY} characters`);
  }
  return value;
}

function parseStatus(value: unknown): AnnouncementStatus {
  if (typeof value !== "string" || !(announcementStatuses as readonly string[]).includes(value)) {
    throw validationError(`status must be one of: ${announcementStatuses.join(", ")}`);
  }
  return value as AnnouncementStatus;
}

function parseBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw validationError(`${field} must be a boolean`);
  }
  return value;
}

function parseVisibility(value: unknown): AnnouncementVisibility {
  if (typeof value !== "string" || !(announcementVisibilities as readonly string[]).includes(value)) {
    throw validationError(`visibility must be one of: ${announcementVisibilities.join(", ")}`);
  }
  return value as AnnouncementVisibility;
}

function optionalDepartmentId(value: unknown): string | null {
  if (value === null) return null;
  return requireUuid(value, "departmentId");
}

function parseRankIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw validationError("visibleRankIds must be an array of rank ids");
  }
  const ids = value.map((id) => requireUuid(id, "visibleRankIds"));
  return [...new Set(ids)];
}

async function ensureDepartmentExists(departmentId: string) {
  const department = await db.query.departments.findFirst({
    where: eq(schema.departments.id, departmentId)
  });
  if (!department || department.archivedAt) {
    throw validationError("The target department was not found");
  }
}

async function ensureRanksExist(rankIds: string[]) {
  const rows = await db
    .select({ id: schema.ranks.id })
    .from(schema.ranks)
    .where(and(inArray(schema.ranks.id, rankIds), isNull(schema.ranks.archivedAt)));
  if (rows.length !== rankIds.length) {
    throw validationError("One or more ranks were not found");
  }
}
