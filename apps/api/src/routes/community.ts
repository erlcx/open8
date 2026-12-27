import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import {
  canAccessCommunity,
  hasCommunityPermission,
  holdsPermissionInAnyScope,
  isCommunityOwner
} from "@open8/permissions";
import type { CommunityAccessMode, CommunityBranding, MemberStatus } from "@open8/types";
import { optionalNullableHexColor } from "../lib/parse";

import {
  findCommunity,
  getCommunityAccess,
  memberIdentity,
  type CommunityAccess
} from "../lib/access";
import { accessChanged } from "../lib/access-changed";
import { requireRequestContext, type RequestContext } from "../lib/context";
import { env } from "../lib/env";
import { broadcastCadAccessChanged } from "../lib/cad-realtime";
import { triggerMemberSync } from "../lib/discord-sync";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { joinDepartment } from "../lib/membership";
import { disconnectEveryone } from "../lib/radio-enforce";
import { broadcastRadioAccessChanged } from "../lib/radio-realtime";
import { slugify } from "../lib/slug";
import {
  createStarterContent,
  departmentTemplates,
  isDepartmentTemplate,
  STARTER_TEMPLATE_KEYS
} from "../lib/starter-content";
import { findTemplate } from "../lib/templates";
import { createStarterForm } from "./applications";
import { isDiscordConnected } from "./home";
import { applyTemplate } from "./templates";

const communityAccessModes = new Set<CommunityAccessMode>(["private", "application", "public"]);
const blockedTransferStatuses = new Set<MemberStatus>(["suspended", "removed", "banned"]);

interface CommunityBody {
  name?: unknown;
  shortName?: unknown;
  description?: unknown;
  logoUrl?: unknown;
  bannerUrl?: unknown;
  accentColor?: unknown;
  timezone?: unknown;
  discordInviteUrl?: unknown;
  erlcServerCode?: unknown;
  accessMode?: unknown;
  cadEnabled?: unknown;
  radioEnabled?: unknown;
  weekStartsOn?: unknown;
  warningPointLimit?: unknown;
  settings?: unknown;
  cadAccessSettings?: unknown;
  departments?: unknown;
  owner?: unknown;
}

interface TransferBody {
  targetAccountId?: unknown;
  reason?: unknown;
}

export async function registerCommunityRoutes(app: FastifyInstance) {
  /** The departments setup offers. There's no community to be a member of yet. */
  app.get("/v1/department-templates", async (request) => {
    await requireRequestContext(request);
    return { departments: await departmentTemplates() };
  });

  // First-time setup. The site holds one community, and only the Roblox account named
  // in the server's environment can create it: otherwise whoever signs in first after
  // an install would own the site.
  app.post("/v1/community", async (request) => {
    const context = await requireRequestContext(request);
    if (!canSetUpCommunity(context)) {
      throw forbidden("Only the Roblox account set as OWNER_ROBLOX_ID can set up this site");
    }

    const input = parseCreateCommunityBody(request.body);

    const result = await db.transaction(async (tx) => {
      const [community] = await tx
        .insert(schema.community)
        .values({
          ownerAccountId: context.account.id,
          name: input.name,
          shortName: input.shortName ?? null,
          description: input.description ?? null,
          logoUrl: input.logoUrl ?? null,
          bannerUrl: input.bannerUrl ?? null,
          accentColor: input.accentColor ?? null,
          timezone: input.timezone,
          discordInviteUrl: input.discordInviteUrl ?? null,
          erlcServerCode: input.erlcServerCode ?? null,
          accessMode: input.accessMode,
          cadEnabled: input.cadEnabled,
          radioEnabled: input.radioEnabled,
          settings: mergeCadAccessSettings(input.settings, input.cadAccessSettings)
        })
        .onConflictDoNothing()
        .returning();
      if (!community) {
        throw conflict("This site is already set up");
      }

      const [membership] = await tx
        .insert(schema.communityMemberships)
        .values({
          accountId: context.account.id,
          slug: slugify(context.account.displayName) || "owner",
          status: "active",
          displayName: context.account.displayName,
          joinedAt: new Date()
        })
        .returning();

      const { ownerRank } = await seedSystemRanks(
        tx,
        membership.id,
        context.account.id
      );

      const departments = input.departments
        ? await createStarterContent(tx, context.account.id, input.departments)
        : [];
      const own = departments.find(({ template }) => template === input.owner?.department);
      if (own) {
        await joinDepartment(tx, context.account.id, own.department.id, membership.id);
        const rank = own.ranks.find(({ name }) => name === input.owner?.rank);
        if (!rank) throw validationError("Choose one of the department's ranks");
        await tx.insert(schema.memberRankAssignments).values({
          rankId: rank.id,
          membershipId: membership.id,
          assignedByAccountId: context.account.id
        });
      }
      if (input.accessMode === "application") {
        await createStarterForm(tx, context.account.id, input.name);
      }

      await tx.insert(schema.auditLogs).values({
        actorAccountId: context.account.id,
        area: "community",
        action: "community.created",
        objectType: "community",
        objectId: null,
        metadata: {
          ownerAccountId: context.account.id,
          membershipId: membership.id,
          ownerRankId: ownerRank.id,
          departments: departments.map(({ template }) => template)
        }
      });

      return { community, membership: memberIdentity(membership) };
    });

    // The penal code, record forms and licenses. The site already works without them, and
    // the CMS can add them later, so a problem here doesn't undo the setup.
    try {
      for (const key of input.departments ? STARTER_TEMPLATE_KEYS : []) {
        const template = findTemplate(key);
        if (template) await applyTemplate(context.account.id, template);
      }
    } catch (err) {
      request.log.error({ err }, "failed to add the starter records");
    }

    return result;
  });

  app.get("/v1/community", async (request) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);

    if (!canAccessCommunity(access.subject)) {
      throw forbidden();
    }

    return {
      community: access.community,
      membership: memberIdentity(access.membership),
      counts: await loadCommunityCounts(),
      viewer: buildViewerCapabilities(access),
      // "View as role": whether this caller may preview, and the rank (if any)
      // currently being previewed as — drives the picker and the preview banner.
      preview: { canUse: access.canPreview, activeRankId: access.preview.rankId }
    };
  });

  // The sign-in page needs this before there's a session, so it's open to anyone.
  app.get("/v1/branding", async (): Promise<{ branding: CommunityBranding | null }> => {
    const community = await findCommunity();
    return {
      branding: community
        ? {
            name: community.name,
            logoUrl: community.logoUrl || null,
            accentColor: community.accentColor
          }
        : null
    };
  });

  // What any signed-in account may know before joining, member or not. It backs the
  // landing a non-member gets (the detail route above 404s for them): set the site up,
  // join, apply, or find out it's invite-only.
  app.get("/v1/community/public", async (request) => {
    const context = await requireRequestContext(request);

    const community = await findCommunity();
    if (!community) {
      return {
        community: null,
        canSetUp: canSetUpCommunity(context),
        // The caller's own ID, so an installer on the wrong account knows what to set.
        robloxUserId: context.account.robloxUserId
      };
    }

    const membership = await db.query.communityMemberships.findFirst({
      where: eq(schema.communityMemberships.accountId, context.account.id)
    });

    // Only relevant to `application` communities: whether this account already
    // has a submission in the review pipeline (so the CTA reads "view status").
    let hasPendingApplication = false;
    if (community.accessMode === "application") {
      const pending = await db
        .select({ id: schema.applicationResponses.id })
        .from(schema.applicationResponses)
        .where(
          and(
            eq(schema.applicationResponses.applicantAccountId, context.account.id),
            inArray(schema.applicationResponses.status, ["submitted", "under_review", "interview"])
          )
        )
        .limit(1);
      hasPendingApplication = pending.length > 0;
    }

    return {
      community: {
        name: community.name,
        shortName: community.shortName,
        description: community.description,
        logoUrl: community.logoUrl,
        bannerUrl: community.bannerUrl,
        accessMode: community.accessMode,
        // Where people who can't get in find staff to ask.
        discordInviteUrl: community.discordInviteUrl
      },
      discordConnected: await isDiscordConnected(),
      viewer: {
        isMember: membership?.status === "active",
        membershipStatus: membership?.status ?? null,
        hasPendingApplication
      }
    };
  });

  app.patch("/v1/community", async (request) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);

    if (!hasCommunityPermission(access.subject, "cms.community.update")) {
      throw forbidden();
    }

    const input = parseUpdateCommunityBody(request.body);
    if (input.values.settings) {
      input.values.settings = { ...access.community.settings, ...input.values.settings };
    }
    if (Object.keys(input.values).length === 0) {
      throw validationError("At least one community field must be provided");
    }

    const [community] = await db
      .update(schema.community)
      .set({
        ...input.values,
        updatedAt: new Date()
      })
      .where(eq(schema.community.id, access.community.id))
      .returning();

    await db.insert(schema.auditLogs).values({
      actorAccountId: context.account.id,
      area: "community",
      action: "community.updated",
      objectType: "community",
      objectId: null,
      metadata: {
        changedFields: input.changedFields,
        previous: pickCommunityFields(access.community, input.changedFields),
        next: pickCommunityFields(community, input.changedFields)
      }
    });

    const { cadEnabled, radioEnabled } = access.community;
    if (community.cadEnabled !== cadEnabled || community.radioEnabled !== radioEnabled) {
      broadcastRadioAccessChanged("community.updated");
      // Not awaited: a voice server that's down shouldn't hold up saving the settings.
      void accessChanged("community.updated", request.log);
      if (radioEnabled && !community.radioEnabled) void disconnectEveryone(request.log);
    } else {
      broadcastCadAccessChanged("community.updated");
    }
    return { community };
  });

  app.post(
    "/v1/community/transfer-ownership",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const input = parseTransferBody(request.body);
      const access = await getCommunityAccess(context);

      if (access.community.ownerAccountId !== context.account.id) {
        throw forbidden("Only the current community owner can transfer ownership");
      }

      if (input.targetAccountId === context.account.id) {
        throw conflict("The target member already owns this community");
      }

      const result = await db.transaction(async (tx) => {
        const targetMembership = await tx.query.communityMemberships.findFirst({
          where: eq(schema.communityMemberships.accountId, input.targetAccountId)
        });

        if (!targetMembership) {
          throw notFound("Target member was not found in this community");
        }

        if (blockedTransferStatuses.has(targetMembership.status)) {
          throw blocked("Ownership can only be transferred to an active member");
        }

        const [community] = await tx
          .update(schema.community)
          .set({
            ownerAccountId: input.targetAccountId,
            updatedAt: new Date()
          })
          .where(
            and(
              eq(schema.community.id, access.community.id),
              eq(schema.community.ownerAccountId, context.account.id)
            )
          )
          .returning();
        if (!community) {
          throw conflict("Ownership was already transferred");
        }

        // Move the Owner system rank from the old owner to the new one.
        const ownerRank = await findOwnerRank(tx);
        if (ownerRank) {
          await tx
            .update(schema.memberRankAssignments)
            .set({ removedAt: new Date(), removedByAccountId: context.account.id })
            .where(
              and(
                eq(schema.memberRankAssignments.rankId, ownerRank.id),
                isNull(schema.memberRankAssignments.removedAt)
              )
            );

          await tx.insert(schema.memberRankAssignments).values({
            rankId: ownerRank.id,
            membershipId: targetMembership.id,
            assignedByAccountId: context.account.id
          });
        }

        await tx.insert(schema.auditLogs).values({
          actorAccountId: context.account.id,
          area: "community",
          action: "community.ownership_transferred",
          objectType: "community",
          objectId: null,
          reason: input.reason,
          metadata: {
            previousOwnerAccountId: access.community.ownerAccountId,
            newOwnerAccountId: input.targetAccountId,
            previousOwnerMembershipId: access.membership.id,
            newOwnerMembershipId: targetMembership.id,
            ownerRankId: ownerRank?.id ?? null
          }
        });

        return {
          community,
          previousOwnerMembership: memberIdentity(access.membership),
          newOwnerMembership: memberIdentity(targetMembership)
        };
      });

      triggerMemberSync(result.previousOwnerMembership.id, request.log);
      triggerMemberSync(result.newOwnerMembership.id, request.log);
      await accessChanged("community.ownership_transferred", request.log);
      return result;
    }
  );
}

function canSetUpCommunity({ account }: RequestContext) {
  return env.ownerRobloxId !== "" && account.robloxUserId === env.ownerRobloxId;
}

function parseCreateCommunityBody(body: unknown) {
  const value = parseObject(body) as CommunityBody;
  const name = requiredString(value.name, "name", 2, 120);

  return {
    name,
    shortName: optionalNullableString(value.shortName, "shortName", 24),
    description: optionalNullableString(value.description, "description", 1000),
    logoUrl: optionalImage(value.logoUrl, "logoUrl"),
    bannerUrl: optionalImage(value.bannerUrl, "bannerUrl"),
    accentColor: optionalNullableHexColor(value.accentColor, "accentColor"),
    timezone: optionalTimezone(value.timezone) ?? "UTC",
    discordInviteUrl: optionalUrl(value.discordInviteUrl, "discordInviteUrl"),
    erlcServerCode: optionalNullableString(value.erlcServerCode, "erlcServerCode", 80),
    accessMode: optionalAccessMode(value.accessMode) ?? "private",
    cadEnabled: optionalBoolean(value.cadEnabled, "cadEnabled") ?? true,
    radioEnabled: optionalBoolean(value.radioEnabled, "radioEnabled") ?? true,
    settings: optionalRecord(value.settings, "settings") ?? {},
    cadAccessSettings: optionalRecord(value.cadAccessSettings, "cadAccessSettings"),
    departments: parseStarterDepartments(value.departments),
    owner: parseOwnPlace(value.owner)
  };
}

/** Which departments to start with. Left out, the site starts with nothing but its owner. */
function parseStarterDepartments(value: unknown) {
  if (value === undefined) return null;
  if (!Array.isArray(value)) throw validationError("departments must be a list");
  const departments = value.map((entry) => {
    const { template, name, shortName } = parseObject(entry);
    if (typeof template !== "string" || !isDepartmentTemplate(template)) {
      throw validationError("Unknown department");
    }
    return {
      template,
      name: requiredString(name, "Department name", 2, 120),
      shortName: requiredString(shortName, "Short name", 1, 24)
    };
  });
  for (const key of ["template", "name"] as const) {
    if (new Set(departments.map((department) => department[key])).size < departments.length) {
      throw validationError("Two departments can't be the same");
    }
  }
  return departments;
}

/** The department and rank the owner takes for themselves. */
function parseOwnPlace(value: unknown) {
  if (value === undefined || value === null) return null;
  const { department, rank } = parseObject(value);
  return {
    department: requiredString(department, "owner.department", 1, 80),
    rank: requiredString(rank, "owner.rank", 1, 120)
  };
}

function parseUpdateCommunityBody(body: unknown) {
  const value = parseObject(body) as CommunityBody;
  const values: Partial<typeof schema.community.$inferInsert> = {};
  const changedFields: string[] = [];

  assignOptional(values, changedFields, "name", optionalString(value.name, "name", 120, 2));
  assignOptional(values, changedFields, "shortName", optionalNullableString(value.shortName, "shortName", 24));
  assignOptional(values, changedFields, "description", optionalNullableString(value.description, "description", 1000));
  assignOptional(values, changedFields, "logoUrl", optionalImage(value.logoUrl, "logoUrl"));
  assignOptional(values, changedFields, "bannerUrl", optionalImage(value.bannerUrl, "bannerUrl"));
  assignOptional(values, changedFields, "accentColor", optionalNullableHexColor(value.accentColor, "accentColor"));
  assignOptional(values, changedFields, "timezone", optionalTimezone(value.timezone));
  assignOptional(values, changedFields, "discordInviteUrl", optionalUrl(value.discordInviteUrl, "discordInviteUrl"));
  assignOptional(values, changedFields, "erlcServerCode", optionalNullableString(value.erlcServerCode, "erlcServerCode", 80));
  assignOptional(values, changedFields, "accessMode", optionalAccessMode(value.accessMode));
  assignOptional(values, changedFields, "cadEnabled", optionalBoolean(value.cadEnabled, "cadEnabled"));
  assignOptional(values, changedFields, "radioEnabled", optionalBoolean(value.radioEnabled, "radioEnabled"));
  assignOptional(values, changedFields, "weekStartsOn", optionalWeekday(value.weekStartsOn));
  assignOptional(values, changedFields, "warningPointLimit", optionalPointLimit(value.warningPointLimit));

  const settings = optionalRecord(value.settings, "settings");
  const cadAccessSettings = optionalRecord(value.cadAccessSettings, "cadAccessSettings");
  if (settings !== undefined || cadAccessSettings !== undefined) {
    values.settings = mergeCadAccessSettings(settings ?? {}, cadAccessSettings);
    changedFields.push("settings");
  }

  return { values, changedFields };
}

function parseTransferBody(body: unknown) {
  const value = parseObject(body) as TransferBody;

  return {
    targetAccountId: requiredString(value.targetAccountId, "targetAccountId", 36, 36),
    reason: optionalString(value.reason, "reason", 500)
  };
}

/** Active members and departments, for the community overview. */
async function loadCommunityCounts() {
  const [[members], [departments]] = await Promise.all([
    db
      .select({ value: count() })
      .from(schema.communityMemberships)
      .where(eq(schema.communityMemberships.status, "active")),
    db
      .select({ value: count() })
      .from(schema.departments)
      .where(isNull(schema.departments.archivedAt))
  ]);
  return { members: members?.value ?? 0, departments: departments?.value ?? 0 };
}

function buildViewerCapabilities({ community, subject }: CommunityAccess) {
  return {
    accountId: subject.accountId,
    isOwner: isCommunityOwner(subject),
    canUpdate: hasCommunityPermission(subject, "cms.community.update"),
    canReadMembers:
      hasCommunityPermission(subject, "cms.members.read") ||
      hasCommunityPermission(subject, "cms.members.manage"),
    canManageMembers: hasCommunityPermission(subject, "cms.members.manage"),
    // These two reach at least one department; the lists have only who they may see.
    canManageActivity: holdsPermissionInAnyScope(subject, "cms.activity.manage"),
    canManageWarnings: holdsPermissionInAnyScope(subject, "cms.warnings.manage"),
    canReadDepartments: hasCommunityPermission(subject, "cms.departments.read"),
    /** At least their own; the list has the ones they may see. */
    canSeeDepartments: holdsPermissionInAnyScope(subject, "cms.departments.read"),
    canManageDepartments: hasCommunityPermission(subject, "cms.departments.manage"),
    canManageRanks: hasCommunityPermission(subject, "cms.ranks.manage"),
    canManageDiscord: hasCommunityPermission(subject, "cms.discord.manage"),
    // Whether this member can connect the game server and manage its server key.
    canManageIntegrations: hasCommunityPermission(subject, "cms.integrations.manage"),
    canReadAudit: hasCommunityPermission(subject, "cms.audit.read"),
    // Whether this member can open the owner/admin media library (which surfaces
    // sensitive character/record images). Field pickers reuse each field's own edit
    // permission and do not require this.
    canManageMedia: hasCommunityPermission(subject, "cms.media.manage"),
    // Whether this member can open the CAD at all (it's on, and they hold cad.access in
    // any scope); the CAD resolves the full capability picture at GET .../cad/access.
    canAccessCad: community.cadEnabled && holdsPermissionInAnyScope(subject, "cad.access"),
    // Whether this member can configure which CAD modules the community runs.
    canManageCadSettings: hasCommunityPermission(subject, "cad.settings.manage"),
    // Whether this member can open Radio at all (it's on, and they hold any radio
    // permission in any scope, matching the Radio routes' gate); Radio resolves
    // per-channel capability server-side at GET .../radio/channels.
    canAccessRadio:
      community.radioEnabled &&
      (holdsPermissionInAnyScope(subject, "radio.access") ||
        holdsPermissionInAnyScope(subject, "radio.channels.manage") ||
        holdsPermissionInAnyScope(subject, "radio.members.moderate")),
    canReadSchemas: hasCommunityPermission(subject, "cms.records.schema.read"),
    canManageSchemas: hasCommunityPermission(subject, "cms.records.schema.manage"),
    canReadDatasets: hasCommunityPermission(subject, "cms.records.datasets.read"),
    canManageDatasets: hasCommunityPermission(subject, "cms.records.datasets.manage"),
    canReadRecords: hasCommunityPermission(subject, "cms.records.read"),
    canManageRecords: hasCommunityPermission(subject, "cms.records.manage"),
    // Any active member can read documents (per-document visibility is resolved
    // server-side); these flags drive staff-only affordances.
    canReadAllDocuments:
      hasCommunityPermission(subject, "cms.documents.read") ||
      hasCommunityPermission(subject, "cms.documents.manage"),
    canManageDocuments: hasCommunityPermission(subject, "cms.documents.manage"),
    // Any active member can read announcements (per-announcement visibility is
    // resolved server-side); these flags drive staff-only affordances.
    canReadAllAnnouncements:
      hasCommunityPermission(subject, "cms.announcements.read") ||
      hasCommunityPermission(subject, "cms.announcements.manage"),
    canManageAnnouncements: hasCommunityPermission(subject, "cms.announcements.manage"),
    // Reachable by staff readers/managers or any department rank that can review or edit.
    canReadApplications:
      hasCommunityPermission(subject, "cms.applications.read") ||
      hasCommunityPermission(subject, "cms.applications.manage") ||
      holdsPermissionInAnyScope(subject, "cms.applications.review") ||
      holdsPermissionInAnyScope(subject, "cms.applications.edit"),
    // Community-wide form authority (any form, incl. community/join). Per-form
    // department authority is resolved server-side and surfaced as `canEdit`.
    canManageApplications: hasCommunityPermission(subject, "cms.applications.manage"),
    // Departments whose ranks let this viewer build forms (drives the create dialog).
    applicationEditDepartmentIds: (subject.permissions ?? [])
      .filter(
        (permission) =>
          permission.key === "cms.applications.edit" &&
          permission.scope === "department" &&
          permission.departmentId
      )
      .map((permission) => permission.departmentId as string)
  };
}

/**
 * Seed a new community's two non-deletable system ranks — "Owner" (admin, held
 * by the community owner) and "Everyone" (the implicit baseline for every member)
 * — and assign Owner to the owner's membership.
 */
async function seedSystemRanks(
  tx: DbExecutor,
  ownerMembershipId: string,
  actorAccountId: string
) {
  const [everyoneRank] = await tx
    .insert(schema.ranks)
    .values({ name: "Everyone", systemKey: "everyone", position: 1000 })
    .returning();

  const [ownerRank] = await tx
    .insert(schema.ranks)
    .values({ name: "Owner", systemKey: "owner", position: 0, isAdmin: true })
    .returning();

  await tx.insert(schema.memberRankAssignments).values({
    rankId: ownerRank.id,
    membershipId: ownerMembershipId,
    assignedByAccountId: actorAccountId
  });

  return { ownerRank, everyoneRank };
}

async function findOwnerRank(tx: DbExecutor) {
  return tx.query.ranks.findFirst({
    where: and(eq(schema.ranks.systemKey, "owner"), isNull(schema.ranks.archivedAt))
  });
}

function parseObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object");
  }

  return body as Record<string, unknown>;
}

function requiredString(value: unknown, field: string, minLength: number, maxLength: number) {
  const parsed = optionalString(value, field, maxLength, minLength);
  if (parsed === undefined || parsed === null) {
    throw validationError(`${field} is required`);
  }

  return parsed;
}

function optionalString(value: unknown, field: string, maxLength: number, minLength = 0) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    throw validationError(`${field} must be a string`);
  }

  if (typeof value !== "string") {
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

function optionalNullableString(value: unknown, field: string, maxLength: number, minLength = 0) {
  if (value === null) {
    return null;
  }

  return optionalString(value, field, maxLength, minLength);
}

/** One of our own uploads, stored without the site's address, or an image elsewhere. */
function optionalImage(value: unknown, field: string) {
  return typeof value === "string" && /^\/images\/[\w./-]+$/.test(value.trim())
    ? optionalString(value, field, 500)
    : optionalUrl(value, field);
}

function optionalUrl(value: unknown, field: string) {
  const parsed = optionalString(value, field, 500);
  if (!parsed) {
    return parsed;
  }

  try {
    const url = new URL(parsed);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error("Unsupported protocol");
    }
  } catch {
    throw validationError(`${field} must be a valid HTTP URL`);
  }

  return parsed;
}

function optionalTimezone(value: unknown) {
  const timeZone = optionalString(value, "timezone", 80);
  if (timeZone === undefined) {
    return undefined;
  }

  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    throw validationError("timezone must be a time zone name like Europe/London");
  }

  return timeZone;
}

function optionalAccessMode(value: unknown) {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string" || !communityAccessModes.has(value as CommunityAccessMode)) {
    throw validationError("accessMode must be private, application, or public");
  }

  return value as CommunityAccessMode;
}

function optionalBoolean(value: unknown, field: string) {
  if (value !== undefined && typeof value !== "boolean") {
    throw validationError(`${field} must be true or false`);
  }

  return value;
}

function optionalPointLimit(value: unknown) {
  if (value === undefined || value === null) return value;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 1000) {
    throw validationError("The point limit must be a whole number from 1 to 1000");
  }
  return value as number;
}

/** 0 is Sunday. */
function optionalWeekday(value: unknown) {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 6) {
    throw validationError("weekStartsOn must be a day from 0 (Sunday) to 6 (Saturday)");
  }
  return value as number;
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

function mergeCadAccessSettings(
  settings: Record<string, unknown>,
  cadAccessSettings?: Record<string, unknown>
) {
  if (cadAccessSettings === undefined) {
    return settings;
  }

  return {
    ...settings,
    cadAccess: cadAccessSettings
  };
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

function pickCommunityFields(
  community: typeof schema.community.$inferSelect,
  fields: readonly string[]
) {
  return Object.fromEntries(fields.map((field) => [field, community[field as keyof typeof community]]));
}
