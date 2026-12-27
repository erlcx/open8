import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, ilike, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound } from "../lib/errors";
import { loadFieldDefinitions, listFieldDefinitions, type FieldScope } from "../lib/field-definitions";
import {
  isUuid,
  optionalNullableString,
  optionalQueryString,
  optionalUuid,
  parseObject,
  parseValues,
  requiredString,
  requireUuid
} from "../lib/parse";
import { normalizeFieldValues } from "../lib/record-schema";
import { uploadedImage } from "../lib/uploaded-image";

interface CharacterParams {
  characterId: string;
}

interface CharacterListQuery {
  membershipId?: string;
  search?: string;
}

type Character = typeof schema.characters.$inferSelect;

export async function registerCharacterRoutes(app: FastifyInstance) {
  app.get(
    "/v1/characters",
    async (request: FastifyRequest<{ Querystring: CharacterListQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const canReadAll = hasCommunityPermission(access.subject, "cms.records.read");
      const search = optionalQueryString(request.query.search, "search", 120);
      const membershipFilter = optionalQueryString(request.query.membershipId, "membershipId", 36);

      const filters = [
        isNull(schema.characters.archivedAt),
        // Members only ever see their own characters; staff with read can scope
        // to one member or list the whole community.
        canReadAll
          ? membershipFilter
            ? eq(schema.characters.membershipId, requireUuid(membershipFilter, "membershipId"))
            : undefined
          : eq(schema.characters.membershipId, access.membership.id),
        search ? ilike(schema.characters.displayName, `%${search}%`) : undefined
      ].filter(Boolean);

      // The owner is joined in rather than left to the client. A character carried
      // only a `membershipId`, so the CMS fetched the entire member roster on every
      // character list and profile just to turn one id into a name — and silently
      // rendered "—" for anyone without `members.read`.
      const [rows, fields] = await Promise.all([
        db
          .select({ character: schema.characters, owner: ownerColumns })
          .from(schema.characters)
          .leftJoin(
            schema.communityMemberships,
            eq(schema.characters.membershipId, schema.communityMemberships.id)
          )
          .leftJoin(
            schema.platformAccounts,
            eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
          )
          .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
          .where(and(...filters))
          .orderBy(desc(schema.characters.createdAt)),
        listFieldDefinitions(db, characterScope())
      ]);

      const characters = rows.map((row) => ({ ...row.character, owner: serializeOwner(row.owner) }));
      return { characters, fields };
    }
  );

  app.post(
    "/v1/characters",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const input = parseCharacterBody(request.body, { requireDisplayName: true });

      const character = await applyCharacterCreate(access, {
        membershipId: input.membershipId,
        displayName: input.displayName!,
        idPhotoUrl: input.idPhotoUrl ?? null,
        values: input.values
      });
      return { character };
    }
  );

  app.get(
    "/v1/characters/:characterId",
    async (request: FastifyRequest<{ Params: CharacterParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const character = await ensureCharacter(request.params.characterId);

      if (!ownsCharacter(access, character) && !hasCommunityPermission(access.subject, "cms.records.read")) {
        throw forbidden();
      }

      const [fields, owner] = await Promise.all([
        listFieldDefinitions(db, characterScope()),
        loadCharacterOwner(character.membershipId)
      ]);
      return { character: { ...character, owner }, fields };
    }
  );

  app.patch(
    "/v1/characters/:characterId",
    async (request: FastifyRequest<{ Params: CharacterParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const current = await ensureCharacter(request.params.characterId);

      const onBehalf = !ownsCharacter(access, current);
      if (onBehalf) {
        requireRecordsManage(access);
      }

      const input = parseCharacterBody(request.body, { requireDisplayName: false });
      const scope = characterScope();

      const character = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.characters.$inferInsert> = { updatedAt: new Date() };
        if (input.displayName !== undefined) patch.displayName = input.displayName;
        if (input.idPhotoUrl !== undefined) patch.idPhotoUrl = input.idPhotoUrl;
        if (input.valuesProvided) {
          const definitions = await loadFieldDefinitions(tx, scope);
          patch.values = normalizeFieldValues(definitions, input.values);
        }

        const [updated] = await tx
          .update(schema.characters)
          .set(patch)
          .where(eq(schema.characters.id, current.id))
          .returning();

        if (onBehalf) {
          await writeAudit(tx, {
            actorAccountId: context.account.id,
            area: "record",
            action: "character.updated",
            objectType: "character",
            objectId: updated.id,
            metadata: { membershipId: current.membershipId, previous: current, next: updated }
          });
        }

        return updated;
      });

      return { character };
    }
  );

  app.delete(
    "/v1/characters/:characterId",
    async (request: FastifyRequest<{ Params: CharacterParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const current = await ensureCharacter(request.params.characterId);

      const onBehalf = !ownsCharacter(access, current);
      if (onBehalf) {
        requireRecordsManage(access);
      }

      // Soft archive: characters anchor vehicles, licenses, and records, so the
      // row is retired rather than destroyed.
      await db.transaction(async (tx) => {
        await tx
          .update(schema.characters)
          .set({
            archivedAt: new Date(),
            archivedByAccountId: context.account.id,
            updatedAt: new Date()
          })
          .where(eq(schema.characters.id, current.id));

        if (onBehalf) {
          await writeAudit(tx, {
            actorAccountId: context.account.id,
            area: "record",
            action: "character.archived",
            objectType: "character",
            objectId: current.id,
            metadata: { membershipId: current.membershipId, character: current }
          });
        }
      });

      return { ok: true };
    }
  );
}

/**
 * Register a character with the HTTP route's rules: a member registers their
 * own; staff (`cms.records.manage`) register on a member's behalf, audited.
 * Shared by the character routes and the bot's internal Discord routes.
 */
export async function applyCharacterCreate(
  access: CommunityAccess,
  input: {
    membershipId?: string;
    displayName: string;
    idPhotoUrl?: string | null;
    values: Record<string, unknown>;
  }
) {
  const actorAccountId = access.membership.accountId;
  const targetMembershipId = input.membershipId ?? access.membership.id;
  const onBehalf = targetMembershipId !== access.membership.id;
  if (onBehalf) {
    requireRecordsManage(access);
    await ensureMembership(targetMembershipId);
  }

  const scope = characterScope();

  return db.transaction(async (tx) => {
    const definitions = await loadFieldDefinitions(tx, scope);
    const values = normalizeFieldValues(definitions, input.values);

    const [created] = await tx
      .insert(schema.characters)
      .values({
        membershipId: targetMembershipId,
        displayName: input.displayName,
        idPhotoUrl: input.idPhotoUrl ?? null,
        values,
        createdByAccountId: actorAccountId
      })
      .returning();

    if (onBehalf) {
      await writeAudit(tx, {
        actorAccountId,
        area: "record",
        action: "character.created",
        objectType: "character",
        objectId: created.id,
        metadata: { membershipId: targetMembershipId, character: created }
      });
    }

    return created;
  });
}

/** The character field-definition scope, for the bot's quick-create modal. */
export function characterFieldScope(): FieldScope {
  return characterScope();
}

function characterScope(): FieldScope {
  return { recordType: "character", targetId: null };
}

/** A member owns a character when it hangs off their own membership. */
function ownsCharacter(access: CommunityAccess, character: Character) {
  return character.membershipId === access.membership.id;
}

function requireRecordsManage(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.records.manage")) {
    throw forbidden();
  }
}

async function ensureCharacter(characterId: string) {
  if (!isUuid(characterId)) {
    throw notFound("Character was not found");
  }

  const character = await db.query.characters.findFirst({
    where: eq(schema.characters.id, characterId)
  });

  if (!character || character.archivedAt) {
    throw notFound("Character was not found");
  }

  return character;
}

/** The owner identity embedded on every character (mirrors vehicles and records). */
const ownerColumns = {
  membershipId: schema.communityMemberships.id,
  slug: schema.communityMemberships.slug,
  status: schema.communityMemberships.status,
  displayName: schema.communityMemberships.displayName,
  accountName: schema.platformAccounts.displayName,
  robloxUsername: schema.platformAccounts.robloxUsername,
  imageUrl: schema.user.image
};

type OwnerRow = {
  [K in keyof typeof ownerColumns]: unknown;
};

function serializeOwner(row: OwnerRow | null) {
  if (!row || !row.membershipId) return null;
  return {
    membershipId: row.membershipId as string,
    slug: row.slug as string | null,
    status: row.status as string,
    displayName:
      ((row.displayName as string | null)?.trim() ||
        (row.accountName as string | null)?.trim()) ??
      "Member",
    robloxUsername: (row.robloxUsername as string | null) ?? null,
    imageUrl: (row.imageUrl as string | null) ?? null
  };
}

async function loadCharacterOwner(membershipId: string) {
  const rows = await db
    .select(ownerColumns)
    .from(schema.communityMemberships)
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
    .where(eq(schema.communityMemberships.id, membershipId))
    .limit(1);
  return serializeOwner(rows[0] ?? null);
}

async function ensureMembership(membershipId: string) {
  const membership = await db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.id, membershipId)
  });

  if (!membership) {
    throw notFound("Member was not found");
  }

  return membership;
}

interface CharacterBody {
  membershipId?: string;
  displayName?: string;
  idPhotoUrl?: string | null;
  values: Record<string, unknown>;
  valuesProvided: boolean;
}

function parseCharacterBody(body: unknown, opts: { requireDisplayName: boolean }): CharacterBody {
  const value = parseObject(body);

  const displayName =
    opts.requireDisplayName || value.displayName !== undefined
      ? requiredString(value.displayName, "displayName", 1, 120)
      : undefined;

  const idPhotoUrl = optionalNullableString(value.idPhotoUrl, "idPhotoUrl", 2048);

  return {
    membershipId: optionalUuid(value.membershipId, "membershipId"),
    displayName,
    idPhotoUrl: idPhotoUrl && uploadedImage(idPhotoUrl, "idPhotoUrl"),
    values: parseValues(value),
    valuesProvided: value.values !== undefined
  };
}
