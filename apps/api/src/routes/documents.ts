import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import {
  documentStatuses,
  documentVisibilities,
  type DocumentStatus,
  type DocumentVisibility
} from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound, validationError } from "../lib/errors";
import { isUuid, parseObject, requireUuid, requiredString } from "../lib/parse";
import { uniqueSlug } from "../lib/slug";

/** The Drizzle transaction handle (exposes `.query`, `.select`, writes). */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type Document = typeof schema.documents.$inferSelect;

interface DocumentParams {
  documentRef: string;
}

interface VersionParams extends DocumentParams {
  version: string;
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

export async function registerDocumentRoutes(app: FastifyInstance) {
  app.get(
    "/v1/documents",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const audience = canReadAllDocuments(access) ? null : await loadMemberAudience(access.membership.id);

      const rows = await db
        .select()
        .from(schema.documents)
        .where(isNull(schema.documents.archivedAt))
        .orderBy(desc(schema.documents.updatedAt));

      const visible = rows.filter((doc) => canReadDocument(audience, doc));
      const editors = await resolveAccountRefs(visible.map((doc) => doc.updatedByAccountId));

      return {
        documents: visible.map((doc) => serializeListItem(doc, editors)),
        canManage: canManageDocuments(access)
      };
    }
  );

  // Lightweight department + rank references for the editor's targeting pickers.
  // Self-contained (gated on manage) so it doesn't depend on the departments/
  // ranks endpoints, which a documents manager may not be permitted to call.
  app.get(
    "/v1/documents/audience-options",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireDocumentsManage(access);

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
    "/v1/documents",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireDocumentsManage(access);

      const input = await parseDocumentBody(request.body, { requireTitle: true });

      const document = await db.transaction(async (tx) => {
        const slug = await uniqueSlug(input.title!, (candidate) =>
          slugTaken(tx, candidate)
        );

        const [created] = await tx
          .insert(schema.documents)
          .values({
            title: input.title!,
            slug,
            summary: input.summary ?? null,
            body: input.body ?? "",
            status: input.status ?? "draft",
            visibility: input.visibility ?? "members",
            departmentId: input.departmentId ?? null,
            visibleRankIds: input.visibleRankIds ?? [],
            currentVersion: 1,
            createdByAccountId: context.account.id,
            updatedByAccountId: context.account.id
          })
          .returning();

        await writeVersion(tx, created, context.account.id);
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "document",
          action: "document.created",
          objectType: "document",
          objectId: created.id,
          metadata: { document: created }
        });

        return created;
      });

      return { document: await serializeDetail(access, document) };
    }
  );

  app.get(
    "/v1/documents/:documentRef",
    async (request: FastifyRequest<{ Params: DocumentParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const document = await ensureDocument(request.params.documentRef);
      await requireDocumentRead(access, document);

      return { document: await serializeDetail(access, document) };
    }
  );

  app.patch(
    "/v1/documents/:documentRef",
    async (request: FastifyRequest<{ Params: DocumentParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireDocumentsManage(access);
      const current = await ensureDocument(request.params.documentRef);

      const input = await parseDocumentBody(request.body, {
        requireTitle: false,
        current
      });
      if (input.changedFields.length === 0) {
        throw validationError("At least one field must be provided");
      }

      const patch: Partial<typeof schema.documents.$inferInsert> = {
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
      if (input.visibility !== undefined) patch.visibility = input.visibility;
      if (input.departmentProvided) patch.departmentId = input.departmentId ?? null;
      if (input.visibleRankIdsProvided) patch.visibleRankIds = input.visibleRankIds ?? [];

      // A new version snapshot is written only when the content changes.
      const contentChanged =
        (input.title !== undefined && input.title !== current.title) ||
        (input.summaryProvided && (input.summary ?? null) !== current.summary) ||
        (input.body !== undefined && input.body !== current.body);
      if (contentChanged) {
        patch.currentVersion = current.currentVersion + 1;
      }

      const document = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.documents)
          .set(patch)
          .where(eq(schema.documents.id, current.id))
          .returning();

        if (contentChanged) {
          await writeVersion(tx, updated, context.account.id);
        }
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "document",
          action: "document.updated",
          objectType: "document",
          objectId: updated.id,
          metadata: { changedFields: input.changedFields, previous: current, next: updated }
        });

        return updated;
      });

      return { document: await serializeDetail(access, document) };
    }
  );

  app.delete(
    "/v1/documents/:documentRef",
    async (request: FastifyRequest<{ Params: DocumentParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireDocumentsManage(access);
      const current = await ensureDocument(request.params.documentRef);

      await db.transaction(async (tx) => {
        await tx
          .update(schema.documents)
          .set({
            archivedAt: new Date(),
            archivedByAccountId: context.account.id,
            updatedAt: new Date()
          })
          .where(eq(schema.documents.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "document",
          action: "document.archived",
          objectType: "document",
          objectId: current.id,
          metadata: { document: current }
        });
      });

      return { ok: true };
    }
  );

  app.get(
    "/v1/documents/:documentRef/versions",
    async (request: FastifyRequest<{ Params: DocumentParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const document = await ensureDocument(request.params.documentRef);
      await requireDocumentRead(access, document);
      const readable = await loadReadableVersions(access, document);

      const all = await db
        .select()
        .from(schema.documentVersions)
        .where(eq(schema.documentVersions.documentId, document.id))
        .orderBy(desc(schema.documentVersions.version));
      const rows = all.filter((row) => !readable || readable.has(row.version));

      const editors = await resolveAccountRefs(rows.map((row) => row.editedByAccountId));
      return { versions: rows.map((row) => serializeVersion(row, editors)) };
    }
  );

  app.get(
    "/v1/documents/:documentRef/versions/:version",
    async (request: FastifyRequest<{ Params: VersionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const document = await ensureDocument(request.params.documentRef);
      await requireDocumentRead(access, document);

      const version = await ensureVersion(document.id, request.params.version);
      const readable = await loadReadableVersions(access, document);
      if (readable && !readable.has(version.version)) {
        throw notFound("Document version was not found");
      }
      const editors = await resolveAccountRefs([version.editedByAccountId]);
      return { version: serializeVersion(version, editors) };
    }
  );

  app.post(
    "/v1/documents/:documentRef/versions/:version/restore",
    async (request: FastifyRequest<{ Params: VersionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireDocumentsManage(access);
      const current = await ensureDocument(request.params.documentRef);

      const source = await ensureVersion(current.id, request.params.version);

      const document = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.documents)
          .set({
            title: source.title,
            summary: source.summary,
            body: source.body,
            currentVersion: current.currentVersion + 1,
            updatedAt: new Date(),
            updatedByAccountId: context.account.id
          })
          .where(eq(schema.documents.id, current.id))
          .returning();

        await writeVersion(tx, updated, context.account.id);
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "document",
          action: "document.updated",
          objectType: "document",
          objectId: updated.id,
          metadata: { restoredFromVersion: source.version, previous: current, next: updated }
        });

        return updated;
      });

      return { document: await serializeDetail(access, document) };
    }
  );
}

// === access ================================================================

function canManageDocuments(access: CommunityAccess) {
  return hasCommunityPermission(access.subject, "cms.documents.manage");
}

/** Staff who may read every document, including drafts and staff-only ones. */
function canReadAllDocuments(access: CommunityAccess) {
  return canManageDocuments(access) || hasCommunityPermission(access.subject, "cms.documents.read");
}

function requireDocumentsManage(access: CommunityAccess) {
  if (!canManageDocuments(access)) {
    throw forbidden();
  }
}

async function requireDocumentRead(access: CommunityAccess, document: Document) {
  const audience = canReadAllDocuments(access) ? null : await loadMemberAudience(access.membership.id);
  if (!canReadDocument(audience, document)) {
    // The same answer as for one that doesn't exist, so titles can't be guessed.
    throw notFound("Document was not found");
  }
}

/**
 * Which versions the caller may read: all of them for staff (null). Everyone else gets
 * the ones that were published to them at some point, going by the document's audit
 * trail, so an unpublished draft stays private after a later version goes out.
 */
async function loadReadableVersions(access: CommunityAccess, document: Document) {
  if (canReadAllDocuments(access)) return null;

  const [audience, changes] = await Promise.all([
    loadMemberAudience(access.membership.id),
    db
      .select({ metadata: schema.auditLogs.metadata })
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.objectType, "document"),
          eq(schema.auditLogs.objectId, document.id),
          inArray(schema.auditLogs.action, ["document.created", "document.updated"])
        )
      )
  ]);
  const states = changes.map(
    ({ metadata }) => (metadata.next ?? metadata.document) as Document | undefined
  );
  return new Set(
    [document, ...states]
      .filter((state) => state && canReadDocument(audience, state))
      .map((state) => state!.currentVersion)
  );
}

/**
 * Whether the caller may read `document`. Staff (manage/read or the owner) see
 * everything; otherwise only published documents whose single audience rule
 * matches the member's departments/ranks. `audience` is null for staff readers.
 */
function canReadDocument(audience: MemberAudience | null, document: Document) {
  if (audience === null) {
    return true;
  }
  if (document.status !== "published") {
    return false;
  }
  switch (document.visibility) {
    case "members":
      return true;
    case "department":
      return document.departmentId !== null && audience.departmentIds.includes(document.departmentId);
    case "rank":
      return document.visibleRankIds.some((id) => audience.rankIds.includes(id));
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

async function ensureDocument(ref: string): Promise<Document> {
  const document = await db.query.documents.findFirst({
    where: isUuid(ref) ? eq(schema.documents.id, ref) : eq(schema.documents.slug, ref)
  });
  if (!document || document.archivedAt) {
    throw notFound("Document was not found");
  }
  return document;
}

async function ensureVersion(documentId: string, raw: string) {
  const version = Number(raw);
  if (!Number.isInteger(version) || version < 1) {
    throw notFound("Document version was not found");
  }
  const row = await db.query.documentVersions.findFirst({
    where: and(
      eq(schema.documentVersions.documentId, documentId),
      eq(schema.documentVersions.version, version)
    )
  });
  if (!row) {
    throw notFound("Document version was not found");
  }
  return row;
}

async function writeVersion(tx: Tx, document: Document, editorAccountId: string) {
  await tx.insert(schema.documentVersions).values({
    documentId: document.id,
    version: document.currentVersion,
    title: document.title,
    summary: document.summary,
    body: document.body,
    editedByAccountId: editorAccountId
  });
}

/** List-row shape: everything but the (potentially large) body. */
function serializeListItem(document: Document, editors: Map<string, AccountRef>) {
  const { body: _body, ...rest } = document;
  return { ...rest, updatedBy: refFor(document.updatedByAccountId, editors) };
}

async function serializeDetail(access: CommunityAccess, document: Document) {
  const refs = await resolveAccountRefs([document.createdByAccountId, document.updatedByAccountId]);
  return {
    ...document,
    createdBy: refFor(document.createdByAccountId, refs),
    updatedBy: refFor(document.updatedByAccountId, refs),
    canManage: canManageDocuments(access)
  };
}

function serializeVersion(
  version: typeof schema.documentVersions.$inferSelect,
  editors: Map<string, AccountRef>
) {
  return { ...version, editedBy: refFor(version.editedByAccountId, editors) };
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
  const existing = await tx.query.documents.findFirst({
    where: eq(schema.documents.slug, slug)
  });
  return existing ? existing.id !== excludeId : false;
}

// === request body parsing ==================================================

interface DocumentBody {
  title?: string;
  summary?: string | null;
  summaryProvided: boolean;
  body?: string;
  status?: DocumentStatus;
  visibility?: DocumentVisibility;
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
async function parseDocumentBody(
  raw: unknown,
  options: { requireTitle: boolean; current?: Document }
): Promise<DocumentBody> {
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

  let status: DocumentStatus | undefined;
  if (value.status !== undefined) {
    status = parseStatus(value.status);
    changedFields.push("status");
  }

  let visibility: DocumentVisibility | undefined;
  if (value.visibility !== undefined) {
    visibility = parseVisibility(value.visibility);
    changedFields.push("visibility");
  }

  const departmentInput = value.departmentId !== undefined ? optionalDepartmentId(value.departmentId) : undefined;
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

function parseStatus(value: unknown): DocumentStatus {
  if (typeof value !== "string" || !(documentStatuses as readonly string[]).includes(value)) {
    throw validationError(`status must be one of: ${documentStatuses.join(", ")}`);
  }
  return value as DocumentStatus;
}

function parseVisibility(value: unknown): DocumentVisibility {
  if (typeof value !== "string" || !(documentVisibilities as readonly string[]).includes(value)) {
    throw validationError(`visibility must be one of: ${documentVisibilities.join(", ")}`);
  }
  return value as DocumentVisibility;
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
