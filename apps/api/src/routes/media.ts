import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission, holdsPermissionInAnyScope } from "@open8/permissions";
import { imageScopes, sensitiveImageScopes, type ImageScope } from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { ingestExternalImage } from "../lib/cdn-ingest";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound, validationError } from "../lib/errors";
import {
  isUuid,
  optionalNullableString,
  optionalQueryString,
  parseObject,
  requiredString
} from "../lib/parse";
import { uploadedImage } from "../lib/uploaded-image";
import { lookupRobloxHeadshot } from "../lib/roblox";

interface ImageParams {
  imageId: string;
}

type CommunityImage = typeof schema.communityImages.$inferSelect;
type PlatformImageAsset = typeof schema.platformImageAssets.$inferSelect;

const MAX_URL = 2048;
const MAX_LABEL = 120;
const LIBRARY_PAGE = 60;
const PICKER_LIMIT = 120;

function isImageScope(value: unknown): value is ImageScope {
  return typeof value === "string" && (imageScopes as readonly string[]).includes(value);
}

function isSensitiveScope(scope: ImageScope): boolean {
  return sensitiveImageScopes.includes(scope);
}

/**
 * Whether the caller may add/browse images of a scope in this community. A
 * scoped picker reuses the *same permission needed to edit the
 * target field*. Department/rank icons are department-tier, so "manages that field
 * somewhere" (any scope) is enough to reuse a brand image across the community; the
 * actual field write stays gated per-department on its own route. Sensitive scopes
 * require the records permission (or subject ownership, checked separately).
 */
function canUseScope(access: CommunityAccess, scope: ImageScope): boolean {
  const subject = access.subject;
  switch (scope) {
    case "community_brand":
    case "general":
      return hasCommunityPermission(subject, "cms.community.update");
    case "department_icon":
      return holdsPermissionInAnyScope(subject, "cms.departments.manage");
    case "rank_icon":
      return holdsPermissionInAnyScope(subject, "cms.ranks.manage");
    case "cad_map":
      return hasCommunityPermission(subject, "cad.settings.manage");
    case "character_photo":
    case "record_image":
      return hasCommunityPermission(subject, "cms.records.manage");
    default:
      return false;
  }
}

function requireMediaManage(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.media.manage")) {
    throw forbidden("You do not have permission to manage the media library");
  }
}

/** Confirm the caller may register an image of this scope. Non-sensitive scopes use
 * the field-edit permission; sensitive scopes additionally allow the member who owns
 * the referenced subject (so a member can register their own character photo). */
async function assertCanRegister(
  access: CommunityAccess,
  scope: ImageScope,
  subjectType: string | null,
  subjectId: string | null
) {
  if (canUseScope(access, scope)) return;

  if (isSensitiveScope(scope) && subjectType && subjectId) {
    const owns = await callerOwnsSubject(access, subjectType, subjectId);
    if (owns) return;
  }

  throw forbidden("You do not have permission to add that image");
}

async function callerOwnsSubject(
  access: CommunityAccess,
  subjectType: string,
  subjectId: string
): Promise<boolean> {
  if (subjectType === "membership") {
    return subjectId === access.membership.id;
  }
  if (subjectType === "character") {
    const character = await db.query.characters.findFirst({
      where: eq(schema.characters.id, subjectId)
    });
    return Boolean(character && character.membershipId === access.membership.id);
  }
  return false;
}

function serializePickerImage(image: CommunityImage) {
  return {
    id: image.id,
    scope: image.scope,
    url: image.url,
    label: image.label,
    width: image.width,
    height: image.height,
    createdAt: image.createdAt
  };
}

function serializeDefault(asset: PlatformImageAsset) {
  return {
    id: asset.id,
    label: asset.label,
    url: asset.url,
    purposes: asset.purposes,
    width: asset.width,
    height: asset.height,
    metadata: asset.metadata
  };
}

async function loadDefaultsForScope(scope: ImageScope) {
  const assets = await db.select().from(schema.platformImageAssets);
  return assets
    .filter((asset) => asset.purposes.includes(scope))
    .map(serializeDefault);
}

export async function registerMediaRoutes(app: FastifyInstance) {
  // Scoped picker feed: the community's reusable images for a scope plus any
  // compatible platform defaults. Sensitive scopes are never listed here — they
  // only appear in the owner media library.
  app.get(
    "/v1/images",
    async (request: FastifyRequest<{ Querystring: { scope?: string } }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const scope = request.query.scope;
      if (!isImageScope(scope)) {
        throw validationError(`scope must be one of: ${imageScopes.join(", ")}`);
      }
      if (isSensitiveScope(scope)) {
        throw forbidden("That image scope is not browsable from a field picker");
      }
      if (!canUseScope(access, scope)) {
        throw forbidden("You do not have permission to choose that image");
      }

      const images = await db
        .select()
        .from(schema.communityImages)
        .where(
          and(eq(schema.communityImages.scope, scope), isNull(schema.communityImages.archivedAt))
        )
        .orderBy(desc(schema.communityImages.updatedAt))
        .limit(PICKER_LIMIT);

      return {
        images: images.map(serializePickerImage),
        defaults: await loadDefaultsForScope(scope)
      };
    }
  );

  // Register a just-uploaded image into the community's scoped library. Called by
  // the shared picker after a successful CDN upload so uploads become reusable and
  // show up in the media library. Idempotent per (community, cdnKey).
  app.post(
    "/v1/images",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const body = parseObject(request.body);
      const scope = body.scope;
      if (!isImageScope(scope)) {
        throw validationError(`scope must be one of: ${imageScopes.join(", ")}`);
      }
      const url = uploadedImage(requiredString(body.url, "url", 1, MAX_URL), "url");
      const cdnKey = optionalNullableString(body.cdnKey, "cdnKey", 512) ?? null;
      const label = optionalNullableString(body.label, "label", MAX_LABEL) ?? null;
      const subjectType = optionalNullableString(body.subjectType, "subjectType", 64) ?? null;
      const subjectId =
        body.subjectId == null ? null : isUuid(body.subjectId) ? body.subjectId : null;
      const fieldKey = optionalNullableString(body.fieldKey, "fieldKey", 128) ?? null;
      const width = typeof body.width === "number" ? Math.round(body.width) : null;
      const height = typeof body.height === "number" ? Math.round(body.height) : null;

      await assertCanRegister(access, scope, subjectType, subjectId);

      // Idempotent: re-registering the same upload returns the existing row.
      if (cdnKey) {
        const existing = await db.query.communityImages.findFirst({
          where: and(
            eq(schema.communityImages.cdnKey, cdnKey),
            isNull(schema.communityImages.archivedAt)
          )
        });
        if (existing) {
          return { image: serializePickerImage(existing) };
        }
      }

      const image = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.communityImages)
          .values({
            scope,
            url,
            cdnKey,
            label,
            width,
            height,
            uploadedByAccountId: access.membership.accountId,
            subjectType,
            subjectId,
            fieldKey
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "media",
          action: "media.image_registered",
          objectType: "community_image",
          objectId: created.id,
          metadata: { scope, cdnKey, subjectType, subjectId }
        });

        return created;
      });

      return { image: serializePickerImage(image) };
    }
  );

  /**
   * Copy a community member's Roblox headshot into our CDN and return the URL, for
   * "use my Roblox avatar" on a character's ID photo.
   *
   * It's a fresh copy rather than a link to the member's account avatar on purpose:
   * the account copy is replaced (and the old object deleted) whenever they change
   * their Roblox avatar, which would blank out every record pointing at it. The
   * headshot is public on Roblox, so membership of this community is the bar.
   */
  app.post(
    "/v1/images/roblox-avatar",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      await getCommunityAccess(context);

      // Check the wiring before doing any work. Without this the request ran all the
      // way to the ingest call and came back as "upload a photo instead", which reads
      // as a limit of the feature rather than an unset variable on the server.
      const body = parseObject(request.body);
      const membershipId = requiredString(body.membershipId, "membershipId", 1, 64);
      if (!isUuid(membershipId)) {
        throw validationError("membershipId must be a valid id");
      }

      const membership = await db.query.communityMemberships.findFirst({
        where: eq(schema.communityMemberships.id, membershipId)
      });
      if (!membership) {
        throw notFound("That member isn't in this community");
      }

      // The membership carries its own Roblox id; fall back to the platform
      // account for a member who joined before it was recorded on the membership.
      let robloxUserId = membership.robloxUserId;
      if (!robloxUserId) {
        const account = await db.query.platformAccounts.findFirst({
          where: eq(schema.platformAccounts.id, membership.accountId)
        });
        robloxUserId = account?.robloxUserId ?? null;
      }
      if (!robloxUserId) {
        throw validationError("That member hasn't linked a Roblox account");
      }

      const headshot = await lookupRobloxHeadshot(robloxUserId);
      if (!headshot.ok) {
        throw validationError(
          headshot.reason === "pending"
            ? "Roblox is still rendering that avatar — try again in a moment"
            : "Couldn't read that member's Roblox avatar"
        );
      }

      try {
        const stored = await ingestExternalImage(headshot.url);
        return { url: stored.url, cdnKey: stored.key || null };
      } catch (err) {
        request.log.error({ err }, "failed to ingest a Roblox avatar");
        throw validationError("Couldn't save that Roblox avatar — upload a photo instead");
      }
    }
  );

  // Owner/admin media library: every image uploaded to the community, including the
  // sensitive character/record photos hidden from field pickers, plus the read-only
  // platform defaults. Gated on cms.media.manage.
  app.get(
    "/v1/media-library",
    async (
      request: FastifyRequest<{
        Querystring: { scope?: string; q?: string; page?: string };
      }>
    ) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireMediaManage(access);

      const scopeFilter = isImageScope(request.query.scope) ? request.query.scope : null;
      const search = (optionalQueryString(request.query.q, "q", 120) ?? "").trim().toLowerCase();
      const page = Math.max(0, Number.parseInt(request.query.page ?? "0", 10) || 0);

      const conditions = [
        isNull(schema.communityImages.archivedAt)
      ];
      if (scopeFilter) {
        conditions.push(eq(schema.communityImages.scope, scopeFilter));
      }

      const rows = await db
        .select()
        .from(schema.communityImages)
        .where(and(...conditions))
        .orderBy(desc(schema.communityImages.createdAt));

      const filtered = search
        ? rows.filter((row) => (row.label ?? "").toLowerCase().includes(search))
        : rows;

      const total = filtered.length;
      const pageRows = filtered.slice(page * LIBRARY_PAGE, page * LIBRARY_PAGE + LIBRARY_PAGE);

      const [uploaderNames, subjectNames] = await Promise.all([
        resolveAccountNames(pageRows.map((row) => row.uploadedByAccountId)),
        resolveSubjectNames(pageRows)
      ]);

      return {
        images: pageRows.map((row) => ({
          id: row.id,
          scope: row.scope,
          url: row.url,
          label: row.label,
          width: row.width,
          height: row.height,
          sensitive: isSensitiveScope(row.scope),
          uploadedBy: row.uploadedByAccountId
            ? { accountId: row.uploadedByAccountId, displayName: uploaderNames.get(row.uploadedByAccountId) ?? null }
            : null,
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          subjectLabel: subjectNames.get(subjectKey(row.subjectType, row.subjectId)) ?? null,
          fieldKey: row.fieldKey,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt
        })),
        total,
        page,
        pageSize: LIBRARY_PAGE,
        defaults: (await db.select().from(schema.platformImageAssets)).map(serializeDefault)
      };
    }
  );

  // Relabel or (safely) re-scope a library image. A sensitive image can't be
  // promoted into a reusable scope and vice-versa, so character/record photos never
  // leak into brand pickers. Gated on cms.media.manage.
  app.patch(
    "/v1/images/:imageId",
    async (request: FastifyRequest<{ Params: ImageParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireMediaManage(access);

      const image = await loadImage(request.params.imageId);
      const body = parseObject(request.body);

      const updates: Partial<typeof schema.communityImages.$inferInsert> = {};
      if ("label" in body) {
        updates.label = optionalNullableString(body.label, "label", MAX_LABEL) ?? null;
      }
      if ("scope" in body) {
        if (!isImageScope(body.scope)) {
          throw validationError(`scope must be one of: ${imageScopes.join(", ")}`);
        }
        if (isSensitiveScope(body.scope) !== isSensitiveScope(image.scope)) {
          throw forbidden("A character or record image can't be moved to a reusable scope");
        }
        updates.scope = body.scope;
      }
      if (Object.keys(updates).length === 0) {
        throw validationError("Nothing to update");
      }
      updates.updatedAt = new Date();

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(schema.communityImages)
          .set(updates)
          .where(eq(schema.communityImages.id, image.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "media",
          action: "media.image_updated",
          objectType: "community_image",
          objectId: image.id,
          metadata: { label: updates.label, scope: updates.scope }
        });

        return row;
      });

      return { image: serializePickerImage(updated) };
    }
  );

  // Archive (soft-delete) a library image so it disappears from pickers. The CDN
  // object is left in place (object cleanup is deferred).
  app.delete(
    "/v1/images/:imageId",
    async (request: FastifyRequest<{ Params: ImageParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireMediaManage(access);

      const image = await loadImage(request.params.imageId);

      await db.transaction(async (tx) => {
        await tx
          .update(schema.communityImages)
          .set({ archivedAt: new Date(), archivedByAccountId: context.account.id, updatedAt: new Date() })
          .where(eq(schema.communityImages.id, image.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "media",
          action: "media.image_archived",
          objectType: "community_image",
          objectId: image.id,
          metadata: { scope: image.scope }
        });
      });

      return { ok: true };
    }
  );
}

async function loadImage(imageId: string): Promise<CommunityImage> {
  if (!isUuid(imageId)) {
    throw notFound("Image was not found");
  }
  const image = await db.query.communityImages.findFirst({
    where: and(eq(schema.communityImages.id, imageId), isNull(schema.communityImages.archivedAt))
  });
  if (!image) {
    throw notFound("Image was not found");
  }
  return image;
}

async function resolveAccountNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: schema.platformAccounts.id, displayName: schema.platformAccounts.displayName })
    .from(schema.platformAccounts)
    .where(inArray(schema.platformAccounts.id, unique));
  return new Map(rows.map((row) => [row.id, row.displayName]));
}

function subjectKey(type: string | null, id: string | null): string {
  return `${type ?? ""}:${id ?? ""}`;
}

/** Resolve friendly labels for character/membership subjects so the library can
 * show sensitive images "by context" rather than as anonymous rows. */
async function resolveSubjectNames(rows: CommunityImage[]): Promise<Map<string, string>> {
  const characterIds = new Set<string>();
  const membershipIds = new Set<string>();
  for (const row of rows) {
    if (!row.subjectId) continue;
    if (row.subjectType === "character") characterIds.add(row.subjectId);
    else if (row.subjectType === "membership") membershipIds.add(row.subjectId);
  }

  const result = new Map<string, string>();

  if (characterIds.size > 0) {
    const characters = await db
      .select({ id: schema.characters.id, displayName: schema.characters.displayName })
      .from(schema.characters)
      .where(inArray(schema.characters.id, [...characterIds]));
    for (const character of characters) {
      result.set(subjectKey("character", character.id), character.displayName);
    }
  }

  if (membershipIds.size > 0) {
    const members = await db
      .select({ id: schema.communityMemberships.id, displayName: schema.communityMemberships.displayName })
      .from(schema.communityMemberships)
      .where(inArray(schema.communityMemberships.id, [...membershipIds]));
    for (const member of members) {
      result.set(subjectKey("membership", member.id), member.displayName ?? "Member");
    }
  }

  return result;
}
