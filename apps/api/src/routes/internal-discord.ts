import type { FastifyInstance } from "fastify";
import { and, asc, eq, ilike, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission, hasDepartmentPermission } from "@open8/permissions";
import { isInternalSecret } from "@open8/service-config";

import { getCommunityAccess, requireCommunity, type CommunityAccess } from "../lib/access";
import { loadFieldDefinitions, type FieldScope } from "../lib/field-definitions";
import type { FieldDefinition } from "../lib/record-schema";
import { blocked, forbidden, notFound, unauthorized, validationError } from "../lib/errors";
import { env } from "../lib/env";
import { optionLabel, parseOptionKey } from "../lib/cad-options";
import { loadCadLists } from "../lib/cad-settings";
import { assertProductOn } from "../lib/products";
import { applyMemberStatusChange } from "./members";
import { applyRankAssignment, applyRankRemoval } from "./ranks";
import { applyApplicationAccept, applyApplicationDeny } from "./applications";
import {
  applyDutyOn,
  applyUnitOffDuty,
  applyUnitStatusChange,
  findOwnActiveUnit,
  listUnitsBoard,
  loadSettableStatuses
} from "./cad-dispatch";
import { applyCharacterCreate, characterFieldScope } from "./characters";
import { applyVehicleCreate, vehicleFieldScope } from "./vehicles";
import {
  applyRecordCreate,
  civilianRecordFieldScope,
  parseCivilianRecordType
} from "./records";

/**
 * Server-to-server routes the Discord bot calls to act on behalf of Discord
 * users. The bot never reads CMS domain tables itself: every command resolves
 * here, where the acting Discord user is mapped to their linked platform
 * account and runs through the exact same access resolver, permission checks,
 * escalation guards, and audit trail as the CMS routes (shared `apply*` cores).
 *
 * Gated by the same shared secret the API uses to call the bot, in reverse.
 */

type Community = typeof schema.community.$inferSelect;
type Membership = typeof schema.communityMemberships.$inferSelect;

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw validationError(`${field} is required`);
  }
  return value.trim();
}

function optionalReason(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw validationError("reason must be a string");
  }
  const trimmed = value.trim();
  if (trimmed.length > 500) {
    throw validationError("reason must be at most 500 characters");
  }
  return trimmed || undefined;
}

/** The community, for a command run in one of its connected servers. */
async function requireGuildCommunity(guildId: string): Promise<Community> {
  const connection = await db.query.discordConnections.findFirst({
    where: and(
      eq(schema.discordConnections.guildId, guildId),
      ne(schema.discordConnections.status, "disconnected"),
      isNull(schema.discordConnections.archivedAt)
    )
  });
  if (!connection) {
    throw notFound("This server isn't connected to an Open8 community.");
  }
  return requireCommunity();
}

/** {@link requireGuildCommunity} for the commands that belong to the CAD. */
async function requireGuildCad(guildId: string): Promise<Community> {
  const community = await requireGuildCommunity(guildId);
  assertProductOn(community, "cad");
  return community;
}

/**
 * Resolve the acting Discord user to their platform account and community
 * access — the same subject the CMS builds for them, so every downstream
 * permission check behaves identically.
 */
async function actorAccess(discordUserId: string, isMutating: boolean): Promise<CommunityAccess> {
  const account = await db.query.platformAccounts.findFirst({
    where: eq(schema.platformAccounts.discordUserId, discordUserId)
  });
  if (!account) {
    throw forbidden("Your Discord isn't linked to an Open8 account yet. Run /verify to link it.");
  }
  return getCommunityAccess({ account, isMutating });
}

/** The target Discord user's membership in the community. */
async function targetMembership(discordUserId: string): Promise<Membership> {
  const rows = await db
    .select({ membership: schema.communityMemberships })
    .from(schema.communityMemberships)
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .where(eq(schema.platformAccounts.discordUserId, discordUserId))
    .limit(1);

  if (!rows[0]) {
    throw notFound("That Discord user isn't linked to a member of this community.");
  }
  return rows[0].membership;
}

function memberName(membership: Membership): string {
  return membership.displayName ?? membership.robloxUsername ?? "Unknown member";
}

/** A ladder: the community's rank list, or one department's, seniors first. */
async function loadLadder(departmentId: string | null) {
  return db
    .select()
    .from(schema.ranks)
    .where(
      and(
        departmentId
          ? eq(schema.ranks.departmentId, departmentId)
          : isNull(schema.ranks.departmentId),
        isNull(schema.ranks.archivedAt),
        // System ranks (Owner, Everyone) aren't assignable steps.
        isNull(schema.ranks.systemKey)
      )
    )
    .orderBy(asc(schema.ranks.position));
}

/** The target's active rank within the ladder, if any. */
async function currentLadderRank(membershipId: string, departmentId: string | null) {
  const rows = await db
    .select({ rank: schema.ranks })
    .from(schema.memberRankAssignments)
    .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
    .where(
      and(
        eq(schema.memberRankAssignments.membershipId, membershipId),
        isNull(schema.memberRankAssignments.removedAt),
        departmentId
          ? eq(schema.ranks.departmentId, departmentId)
          : isNull(schema.ranks.departmentId),
        isNull(schema.ranks.archivedAt),
        isNull(schema.ranks.systemKey)
      )
    )
    .limit(1);
  return rows[0]?.rank ?? null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Resolve a department by id (autocomplete picks), slug, or name. */
async function resolveDepartment(ref: string) {
  if (UUID_PATTERN.test(ref)) {
    const byId = await db.query.departments.findFirst({
      where: and(eq(schema.departments.id, ref), isNull(schema.departments.archivedAt))
    });
    if (!byId) {
      throw notFound("That department no longer exists.");
    }
    return byId;
  }

  const bySlug = await db.query.departments.findFirst({
    where: and(
      eq(schema.departments.slug, ref.toLowerCase()),
      isNull(schema.departments.archivedAt)
    )
  });
  if (bySlug) return bySlug;

  const all = await db
    .select()
    .from(schema.departments)
    .where(isNull(schema.departments.archivedAt));
  const needle = ref.toLowerCase();
  const byName = all.find(
    (department) =>
      department.name.toLowerCase() === needle ||
      (department.shortName ?? "").toLowerCase() === needle
  );
  if (!byName) {
    throw notFound(`No department matches "${ref}".`);
  }
  return byName;
}

/** The quick-create kinds and their field scopes / core-field shapes. */
const QUICK_CREATE_KINDS = ["character", "vehicle", "citation", "warrant", "arrest"] as const;
type QuickCreateKind = (typeof QUICK_CREATE_KINDS)[number];

function parseQuickCreateKind(value: unknown): QuickCreateKind {
  if (typeof value !== "string" || !(QUICK_CREATE_KINDS as readonly string[]).includes(value)) {
    throw validationError(`kind must be one of: ${QUICK_CREATE_KINDS.join(", ")}`);
  }
  return value as QuickCreateKind;
}

function quickCreateScope(kind: QuickCreateKind): FieldScope {
  if (kind === "character") return characterFieldScope();
  if (kind === "vehicle") return vehicleFieldScope();
  return civilianRecordFieldScope(kind);
}

/** Whether the actor may quick-create this kind at all (fail fast, pre-modal). */
function assertQuickCreateAllowed(access: CommunityAccess, kind: QuickCreateKind) {
  if (kind === "character" || kind === "vehicle") {
    return; // Members manage their own; ownership is enforced on create.
  }
  if (!hasCommunityPermission(access.subject, "cms.records.manage")) {
    throw forbidden("You need civilian-records management permission to file records.");
  }
}

/**
 * Resolve a character by display name. Vehicles default to the actor's own
 * characters (staff with records-manage may target anyone's); records search
 * community-wide. With no ref, the actor's only character is used.
 */
async function resolveCharacterRef(
  access: CommunityAccess,
  ref: string | undefined,
  ownOnly: boolean
) {
  const scopeToOwn = ownOnly && !hasCommunityPermission(access.subject, "cms.records.manage");

  // Autocomplete picks pass the character id directly.
  if (ref && UUID_PATTERN.test(ref)) {
    const byId = await db.query.characters.findFirst({
      where: and(eq(schema.characters.id, ref), isNull(schema.characters.archivedAt))
    });
    if (!byId || (scopeToOwn && byId.membershipId !== access.membership.id)) {
      throw notFound("That character was not found.");
    }
    return byId;
  }

  const filters = [
    isNull(schema.characters.archivedAt),
    scopeToOwn || !ref ? eq(schema.characters.membershipId, access.membership.id) : undefined,
    ref ? eq(sql`lower(${schema.characters.displayName})`, ref.toLowerCase()) : undefined
  ].filter((filter): filter is NonNullable<typeof filter> => Boolean(filter));

  const matches = await db
    .select()
    .from(schema.characters)
    .where(and(...filters))
    .limit(11);

  if (matches.length === 0) {
    throw notFound(
      ref
        ? `No character named "${ref}" was found.`
        : "You don't have a character yet. Create one with /character create."
    );
  }
  if (matches.length > 1) {
    const names = matches.map((character) => character.displayName).join(", ");
    throw blocked(
      ref
        ? `More than one character matches "${ref}" (${names}). Use the CMS for this one.`
        : `You have several characters (${names}) — pass the character option to pick one.`
    );
  }
  return matches[0];
}

/** A field definition rendered as a Discord modal text input (images can't be). */
function modalField(definition: FieldDefinition) {
  const config = (definition.config ?? {}) as {
    options?: { value: string; label?: string }[];
    multiple?: boolean;
  };
  let placeholder: string | undefined;
  let paragraph = false;
  switch (definition.type) {
    case "number":
    case "money":
      placeholder = "A number, e.g. 150";
      break;
    case "date":
      placeholder = "YYYY-MM-DD";
      break;
    case "boolean":
      placeholder = "yes or no";
      break;
    case "select": {
      const options = (config.options ?? []).map((option) => option.value);
      const list = options.join(", ").slice(0, 80);
      placeholder = config.multiple ? `Comma-separated: ${list}` : `One of: ${list}`;
      break;
    }
    case "text":
      paragraph = true;
      break;
    default:
      break;
  }
  return {
    key: definition.key,
    label: definition.label.slice(0, 45),
    required: definition.required,
    paragraph,
    placeholder
  };
}

/** Coerce a modal's string inputs into typed values per the field definitions. */
function coerceModalValues(
  definitions: readonly FieldDefinition[],
  raw: Record<string, unknown>
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));

  for (const [key, rawValue] of Object.entries(raw)) {
    const definition = byKey.get(key);
    if (!definition || typeof rawValue !== "string") {
      continue; // Unknown or non-string inputs are dropped, not rejected.
    }
    const value = rawValue.trim();
    if (!value) {
      continue; // Empty = omitted; normalize enforces required fields.
    }

    switch (definition.type) {
      case "number":
      case "money": {
        const numeric = Number(value.replace(/,/g, ""));
        if (!Number.isFinite(numeric)) {
          throw validationError(`${definition.label} must be a number`);
        }
        values[key] = numeric;
        break;
      }
      case "boolean": {
        const lowered = value.toLowerCase();
        if (["yes", "y", "true", "1"].includes(lowered)) values[key] = true;
        else if (["no", "n", "false", "0"].includes(lowered)) values[key] = false;
        else throw validationError(`${definition.label} must be yes or no`);
        break;
      }
      case "select": {
        const config = (definition.config ?? {}) as { multiple?: boolean };
        values[key] = config.multiple
          ? value.split(",").map((part) => part.trim()).filter(Boolean)
          : value;
        break;
      }
      default:
        values[key] = value;
    }
  }
  return values;
}

export async function registerInternalDiscordRoutes(app: FastifyInstance) {
  // Encapsulated scope: the secret gate applies to these routes only.
  await app.register(async (internal) => {
    internal.addHook("preHandler", async (request) => {
      if (!isInternalSecret(request.headers["x-internal-secret"])) {
        throw unauthorized("Invalid internal secret");
      }
    });

    /**
     * Map a guild + Discord user to a community membership (self-serve /sync,
     * guild-join auto-sync).
     */
    internal.post("/internal/discord/resolve-member", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const discordUserId = requireString(body.discordUserId, "discordUserId");

      const community = await requireGuildCommunity(guildId);
      const membership = await targetMembership(discordUserId);

      return {
        communityName: community.name,
        membershipId: membership.id,
        memberName: memberName(membership)
      };
    });

    /** Staff: resolve someone else for /sync @user (requires member management). */
    internal.post("/internal/discord/commands/sync-target", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const targetDiscordUserId = requireString(body.targetDiscordUserId, "targetDiscordUserId");

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, false);
      if (!hasCommunityPermission(access.subject, "cms.members.manage")) {
        throw forbidden("You need member management permission to sync other members.");
      }

      const membership = await targetMembership(targetDiscordUserId);
      return {
        membershipId: membership.id,
        memberName: memberName(membership)
      };
    });

    /** Staff lookup: the Open8 profile behind a Discord user. */
    internal.post("/internal/discord/commands/whois", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const targetDiscordUserId = requireString(body.targetDiscordUserId, "targetDiscordUserId");

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, false);
      if (!hasCommunityPermission(access.subject, "cms.members.read")) {
        throw forbidden("You need member view permission to look up members.");
      }

      const membership = await targetMembership(targetDiscordUserId);

      const [rankRows, departmentRows] = await Promise.all([
        db
          .select({ rank: schema.ranks })
          .from(schema.memberRankAssignments)
          .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
          .where(
            and(
              eq(schema.memberRankAssignments.membershipId, membership.id),
              isNull(schema.memberRankAssignments.removedAt),
              isNull(schema.ranks.archivedAt)
            )
          ),
        db
          .select({ department: schema.departments })
          .from(schema.memberDepartmentAssignments)
          .innerJoin(
            schema.departments,
            eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id)
          )
          .where(
            and(
              eq(schema.memberDepartmentAssignments.membershipId, membership.id),
              isNull(schema.memberDepartmentAssignments.removedAt),
              isNull(schema.departments.archivedAt)
            )
          )
      ]);

      const communityRank = rankRows.find((row) => row.rank.departmentId === null)?.rank ?? null;
      const departments = departmentRows.map((row) => ({
        name: row.department.name,
        rank:
          rankRows.find((r) => r.rank.departmentId === row.department.id)?.rank.name ?? null
      }));

      return {
        memberName: memberName(membership),
        status: membership.status,
        joinedAt: membership.joinedAt,
        robloxUsername: membership.robloxUsername,
        communityRank: communityRank?.name ?? null,
        departments,
        profileUrl: `${env.cmsAppUrl}/members/${membership.slug}`
      };
    });

    /** Department roster grouped by rank ladder. */
    internal.post("/internal/discord/commands/roster", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const departmentRef = requireString(body.department, "department");

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, false);
      const department = await resolveDepartment(departmentRef);
      if (
        !hasCommunityPermission(access.subject, "cms.members.read") &&
        !hasDepartmentPermission(access.subject, "cms.members.read", department.id)
      ) {
        throw forbidden("You need member view permission to see this roster.");
      }

      const [ladder, memberRows] = await Promise.all([
        loadLadder(department.id),
        db
          .select({ membership: schema.communityMemberships, rank: schema.ranks })
          .from(schema.memberDepartmentAssignments)
          .innerJoin(
            schema.communityMemberships,
            eq(schema.memberDepartmentAssignments.membershipId, schema.communityMemberships.id)
          )
          .leftJoin(
            schema.memberRankAssignments,
            and(
              eq(
                schema.memberRankAssignments.membershipId,
                schema.communityMemberships.id
              ),
              isNull(schema.memberRankAssignments.removedAt)
            )
          )
          .leftJoin(
            schema.ranks,
            and(
              eq(schema.memberRankAssignments.rankId, schema.ranks.id),
              eq(schema.ranks.departmentId, department.id),
              isNull(schema.ranks.archivedAt)
            )
          )
          .where(
            and(
              eq(schema.memberDepartmentAssignments.departmentId, department.id),
              isNull(schema.memberDepartmentAssignments.removedAt),
              eq(schema.communityMemberships.status, "active")
            )
          )
      ]);

      // The left joins fan out (one row per rank assignment); collapse to the
      // member's rank in THIS department, if any.
      const byMembership = new Map<
        string,
        { name: string; rankId: string | null }
      >();
      for (const row of memberRows) {
        const existing = byMembership.get(row.membership.id);
        if (!existing || (existing.rankId === null && row.rank)) {
          byMembership.set(row.membership.id, {
            name: memberName(row.membership),
            rankId: row.rank?.id ?? null
          });
        }
      }

      const members = [...byMembership.values()];
      return {
        departmentName: department.name,
        ranks: ladder.map((rank) => ({
          name: rank.name,
          members: members.filter((member) => member.rankId === rank.id).map((m) => m.name)
        })),
        unranked: members.filter((member) => member.rankId === null).map((m) => m.name)
      };
    });

    /** Open application forms, with CMS apply links. */
    internal.post("/internal/discord/commands/apply", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");

      const community = await requireGuildCommunity(guildId);
      const [forms, departments] = await Promise.all([
        db
          .select()
          .from(schema.applicationForms)
          .where(
            and(
              eq(schema.applicationForms.status, "open"),
              isNull(schema.applicationForms.archivedAt)
            )
          ),
        db
          .select({ id: schema.departments.id, name: schema.departments.name })
          .from(schema.departments)
      ]);
      const departmentName = new Map(departments.map((d) => [d.id, d.name]));

      return {
        communityName: community.name,
        applyUrl: `${env.cmsAppUrl}/apply`,
        forms: forms.map((form) => ({
          title: form.title,
          kind: form.kind,
          department: form.targetDepartmentId
            ? departmentName.get(form.targetDepartmentId) ?? null
            : null,
          url: `${env.cmsAppUrl}/apply/${form.slug}`
        }))
      };
    });

    /** Promote/demote one step along a ladder (community or department). */
    internal.post("/internal/discord/commands/rank-step", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const targetDiscordUserId = requireString(body.targetDiscordUserId, "targetDiscordUserId");
      const direction = requireString(body.direction, "direction");
      if (direction !== "promote" && direction !== "demote") {
        throw validationError("direction must be promote or demote");
      }
      const reason = optionalReason(body.reason);

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, true);
      const membership = await targetMembership(targetDiscordUserId);

      const department =
        typeof body.department === "string" && body.department.trim()
          ? await resolveDepartment(body.department.trim())
          : null;

      const ladder = await loadLadder(department?.id ?? null);
      if (ladder.length === 0) {
        throw blocked(
          department
            ? `${department.name} has no ranks to move through.`
            : "This community has no assignable community ranks."
        );
      }
      const current = await currentLadderRank(membership.id, department?.id ?? null);
      const currentIndex = current
        ? ladder.findIndex((rank) => rank.id === current.id)
        : -1;

      if (direction === "promote") {
        // No rank yet → enter the ladder at the bottom; otherwise one step up.
        const next = current
          ? currentIndex > 0
            ? ladder[currentIndex - 1]
            : null
          : ladder[ladder.length - 1];
        if (!next) {
          throw blocked(`${memberName(membership)} is already at the top of the ladder.`);
        }
        await applyRankAssignment(access, request.log, next.id, membership.id, reason);
        return {
          memberName: memberName(membership),
          rankName: next.name,
          previousRankName: current?.name ?? null,
          removed: false,
          departmentName: department?.name ?? null
        };
      }

      // Demote: one step down; from the bottom rank, off the ladder entirely.
      if (!current || currentIndex === -1) {
        throw blocked(`${memberName(membership)} holds no rank on that ladder to demote from.`);
      }
      const next = currentIndex < ladder.length - 1 ? ladder[currentIndex + 1] : null;
      if (next) {
        await applyRankAssignment(access, request.log, next.id, membership.id, reason);
      } else {
        await applyRankRemoval(access, request.log, current.id, membership.id, reason);
      }
      return {
        memberName: memberName(membership),
        rankName: next?.name ?? null,
        previousRankName: current.name,
        removed: next === null,
        departmentName: department?.name ?? null
      };
    });

    /** Suspend a member (same guards as the CMS route, incl. peer protection). */
    internal.post("/internal/discord/commands/suspend", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const targetDiscordUserId = requireString(body.targetDiscordUserId, "targetDiscordUserId");
      const reason = optionalReason(body.reason);

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, true);
      const membership = await targetMembership(targetDiscordUserId);

      await applyMemberStatusChange(
        access,
        request.log,
        membership.id,
        "suspended",
        "member.suspended",
        reason
      );
      return { memberName: memberName(membership) };
    });

    /** Accept/deny an application response from the notification buttons. */
    internal.post("/internal/discord/commands/application-review", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const responseId = requireString(body.responseId, "responseId");
      const decision = requireString(body.decision, "decision");
      if (decision !== "accept" && decision !== "deny") {
        throw validationError("decision must be accept or deny");
      }
      const reason = optionalReason(body.reason);

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, true);

      if (decision === "accept") {
        await applyApplicationAccept(access, request.log, responseId, { reason });
      } else {
        await applyApplicationDeny(access, request.log, responseId, { reason });
      }

      const row = await db
        .select({
          form: { title: schema.applicationForms.title },
          applicant: schema.platformAccounts
        })
        .from(schema.applicationResponses)
        .innerJoin(
          schema.applicationForms,
          eq(schema.applicationResponses.formId, schema.applicationForms.id)
        )
        .innerJoin(
          schema.platformAccounts,
          eq(schema.applicationResponses.applicantAccountId, schema.platformAccounts.id)
        )
        .where(eq(schema.applicationResponses.id, responseId))
        .limit(1);

      return {
        decision,
        formTitle: row[0]?.form.title ?? "Application",
        applicantName:
          row[0]?.applicant.displayName ?? row[0]?.applicant.robloxUsername ?? "the applicant"
      };
    });

    // --- autocomplete -------------------------------------------------------

    /**
     * Option choices for slash-command autocomplete — the member's own
     * departments/callsigns/characters so nothing has to be typed from memory.
     * Values are ids; the resolvers accept them directly.
     */
    internal.post("/internal/discord/autocomplete", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const kind = requireString(body.kind, "kind");
      const query =
        typeof body.query === "string" ? body.query.trim().toLowerCase() : "";

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, false);

      const matches = (name: string) => !query || name.toLowerCase().includes(query);
      let options: { name: string; value: string }[] = [];

      if (kind === "duty-department" || kind === "duty-callsign") {
        // The actor's active department assignments (name + callsign).
        const assignments = await db
          .select({
            department: schema.departments,
            callsign: schema.memberDepartmentAssignments.callsign
          })
          .from(schema.memberDepartmentAssignments)
          .innerJoin(
            schema.departments,
            eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id)
          )
          .where(
            and(
              eq(schema.memberDepartmentAssignments.membershipId, access.membership.id),
              isNull(schema.memberDepartmentAssignments.removedAt),
              isNull(schema.departments.archivedAt)
            )
          )
          .orderBy(asc(schema.departments.name));

        if (kind === "duty-department") {
          options = assignments.map(({ department, callsign }) => ({
            name: callsign ? `${department.name} (${callsign})` : department.name,
            value: department.id
          }));
        } else {
          // Suggest the callsign(s) on file, narrowed to the picked department.
          const departmentRef =
            typeof body.department === "string" && body.department.trim()
              ? body.department.trim()
              : null;
          const department = departmentRef
            ? await resolveDepartment(departmentRef).catch(() => null)
            : null;
          options = [
            ...new Set(
              assignments
                .filter(({ department: d }) => !department || d.id === department.id)
                .map(({ callsign }) => callsign)
                .filter((callsign): callsign is string => Boolean(callsign))
            )
          ].map((callsign) => ({ name: callsign, value: callsign }));
        }
      } else if (kind === "duty-status") {
        options = (await loadSettableStatuses()).map((status) => ({
          name: status.label,
          value: status.key
        }));
      } else if (kind === "department") {
        // Every live department (roster/promote/demote pickers).
        const departments = await db
          .select()
          .from(schema.departments)
          .where(isNull(schema.departments.archivedAt))
          .orderBy(asc(schema.departments.name));
        options = departments.map((department) => ({
          name: department.shortName
            ? `${department.name} (${department.shortName})`
            : department.name,
          value: department.id
        }));
      } else if (kind === "own-character" || kind === "character") {
        // "character" (staff record filing) searches the whole community.
        if (kind === "character" && !hasCommunityPermission(access.subject, "cms.records.manage")) {
          return { options: [] };
        }
        const characters = await db
          .select()
          .from(schema.characters)
          .where(
            and(
              isNull(schema.characters.archivedAt),
              kind === "own-character"
                ? eq(schema.characters.membershipId, access.membership.id)
                : undefined,
              query ? ilike(schema.characters.displayName, `%${query}%`) : undefined
            )
          )
          .orderBy(asc(schema.characters.displayName))
          .limit(25);
        options = characters.map((character) => ({
          name: character.displayName,
          value: character.id
        }));
      } else {
        throw validationError("Unknown autocomplete kind");
      }

      return {
        options: options.filter((option) => matches(option.name)).slice(0, 25)
      };
    });

    // --- CAD: duty + units board -----------------------------------------

    /** Go on duty (optional department by name/slug, optional callsign). */
    internal.post("/internal/discord/commands/duty-on", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");

      await requireGuildCad(guildId);
      const access = await actorAccess(actorDiscordUserId, true);

      const department =
        typeof body.department === "string" && body.department.trim()
          ? await resolveDepartment(body.department.trim())
          : null;
      const callsign =
        typeof body.callsign === "string" && body.callsign.trim()
          ? body.callsign.trim().slice(0, 60)
          : null;

      const unit = await applyDutyOn(access, {
        departmentId: department?.id,
        callsign
      });
      return {
        callsign: unit.callsign,
        departmentName: department?.name ?? null,
        statusName: optionLabel((await loadCadLists()).unitStatuses, unit.status)
      };
    });

    /** Set your own unit's status. */
    internal.post("/internal/discord/commands/duty-status", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const requested = requireString(body.status, "status");
      const note =
        typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;

      await requireGuildCad(guildId);
      const access = await actorAccess(actorDiscordUserId, true);

      const unit = await findOwnActiveUnit(access.membership.id);
      if (!unit) {
        throw blocked("You're not on duty. Use /duty on first.");
      }

      // Discord sends what was typed when no suggestion was picked, so names work too.
      const statuses = await loadSettableStatuses();
      const named = statuses.find(
        (status) => status.label.toLowerCase() === requested.toLowerCase()
      );
      const status = parseOptionKey(named?.key ?? requested, "status", statuses);
      const updated = await applyUnitStatusChange(access, unit, status, note);
      return { callsign: updated.callsign, statusName: optionLabel(statuses, status) };
    });

    /** Go off duty. */
    internal.post("/internal/discord/commands/duty-off", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");

      await requireGuildCad(guildId);
      const access = await actorAccess(actorDiscordUserId, true);

      const unit = await findOwnActiveUnit(access.membership.id);
      if (!unit) {
        throw blocked("You're not on duty.");
      }
      await applyUnitOffDuty(access, unit);
      return { callsign: unit.callsign };
    });

    /** The active-units board (dispatch-read gated). */
    internal.post("/internal/discord/commands/units", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");

      const community = await requireGuildCad(guildId);
      const access = await actorAccess(actorDiscordUserId, false);

      const [units, { unitStatuses }] = await Promise.all([listUnitsBoard(access), loadCadLists()]);
      return {
        communityName: community.name,
        units: units.map((unit) => ({
          memberName: unit.memberName,
          callsign: unit.callsign,
          departmentName: unit.department?.name ?? null,
          statusName: optionLabel(unitStatuses, unit.status),
          assignedCallNumber: unit.assignedCallNumber
        }))
      };
    });

    // --- Quick create (schema-driven modals) ------------------------------

    /**
     * Pre-modal step: authorize the actor, resolve the target character, and
     * return the community's field definitions so the bot can build the modal.
     */
    internal.post("/internal/discord/commands/quick-create-schema", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const kind = parseQuickCreateKind(body.kind);
      const characterRef =
        typeof body.character === "string" && body.character.trim()
          ? body.character.trim()
          : undefined;

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, false);
      assertQuickCreateAllowed(access, kind);

      // Vehicles and records target a character; characters don't.
      const character =
        kind === "character"
          ? null
          : await resolveCharacterRef(access, characterRef, kind === "vehicle");

      const definitions = await loadFieldDefinitions(db, quickCreateScope(kind));
      // Discord modals fit 5 inputs; the core field (name/plate) takes one slot.
      const slots = kind === "character" || kind === "vehicle" ? 4 : 5;
      const usable = definitions.filter((definition) => definition.type !== "image");
      const fields = [
        ...usable.filter((definition) => definition.required),
        ...usable.filter((definition) => !definition.required)
      ]
        .slice(0, slots)
        .map(modalField);
      const omitted = usable.length - fields.length;

      return {
        kind,
        characterId: character?.id ?? null,
        characterName: character?.displayName ?? null,
        fields,
        /** Schema fields that didn't fit the modal (finish in the CMS). */
        omitted
      };
    });

    /** Modal submit: coerce string inputs per schema and create via the cores. */
    internal.post("/internal/discord/commands/quick-create", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const guildId = requireString(body.guildId, "guildId");
      const actorDiscordUserId = requireString(body.actorDiscordUserId, "actorDiscordUserId");
      const kind = parseQuickCreateKind(body.kind);
      const rawValues = (body.values ?? {}) as Record<string, unknown>;

      await requireGuildCommunity(guildId);
      const access = await actorAccess(actorDiscordUserId, true);
      assertQuickCreateAllowed(access, kind);

      const definitions = await loadFieldDefinitions(db, quickCreateScope(kind));
      const values = coerceModalValues(definitions, rawValues);

      if (kind === "character") {
        const displayName = requireString(body.name, "name").slice(0, 120);
        const character = await applyCharacterCreate(access, { displayName, values });
        return {
          label: character.displayName,
          url: `${env.cmsAppUrl}/characters/${character.id}`
        };
      }

      const characterId = requireString(body.characterId, "characterId");
      if (kind === "vehicle") {
        const plate = requireString(body.plate, "plate").slice(0, 20);
        const vehicle = await applyVehicleCreate(access, { characterId, plate, values });
        return {
          label: vehicle.plate,
          url: `${env.cmsAppUrl}/characters/${characterId}`
        };
      }

      const record = await applyRecordCreate(access, parseCivilianRecordType(kind), {
        characterId,
        values
      });
      return {
        label: `${kind} #${record.id.slice(0, 8)}`,
        url: `${env.cmsAppUrl}/characters/${characterId}`
      };
    });
  });
}
