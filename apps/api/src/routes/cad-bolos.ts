import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, exists, gt, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";
import { boloTypes, type BoloType } from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireCadModule } from "../lib/cad-access";
import { loadCadModules } from "../lib/cad-settings";
import { notifyCadEvent } from "../lib/discord-notify";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound, validationError } from "../lib/errors";
import {
  isUuid,
  optionalNullableString,
  optionalQueryString,
  parseObject,
  requiredString,
  requireUuid
} from "../lib/parse";

/**
 * BOLOs ("be on the lookout") — CAD-native operational alerts, not a civilian
 * record type. A person BOLO links to a `characters` row; a vehicle BOLO links to
 * a `vehicles` row. Reading needs any CAD records capability; creating/updating/
 * deactivating needs `cad.bolos.manage` (owner implicit). Every write is audited.
 * Live in-game cross-reference (owner Roblox id / plate) is done in the frontend
 * against the single SSE subscription — these endpoints only expose the join keys.
 */

interface BoloParams {
  boloId: string;
}

interface BoloListQuery {
  status?: string;
  type?: string;
  characterId?: string;
  vehicleId?: string;
}

export async function registerCadBoloRoutes(app: FastifyInstance) {
  /** List BOLOs (active by default; `?status=all`, `?type=`, `?characterId=`, `?vehicleId=`). */
  app.get(
    "/v1/cad/bolos",
    async (request: FastifyRequest<{ Querystring: BoloListQuery }>) => {
      const { access } = await requireCadAccess(request);
      requireBoloRead(access);

      const statusFilter = optionalQueryString(request.query.status, "status", 10) ?? "active";
      const typeFilter = parseTypeQuery(request.query.type);
      const characterId = optionalQueryString(request.query.characterId, "characterId", 36);
      const vehicleId = optionalQueryString(request.query.vehicleId, "vehicleId", 36);

      const filters: (SQL | undefined)[] = [
        statusFilter === "active" ? activeBoloFilter() : undefined,
        typeFilter ? eq(schema.cadBolos.type, typeFilter) : undefined,
        characterId ? eq(schema.cadBolos.characterId, requireUuid(characterId, "characterId")) : undefined,
        vehicleId ? eq(schema.cadBolos.vehicleId, requireUuid(vehicleId, "vehicleId")) : undefined
      ];

      const rows = await selectBolos(and(...filters.filter(Boolean)) as SQL);
      return { bolos: rows.map(mapBolo) };
    }
  );

  /** BOLO detail. */
  app.get(
    "/v1/cad/bolos/:boloId",
    async (request: FastifyRequest<{ Params: BoloParams }>) => {
      const { access } = await requireCadAccess(request);
      requireBoloRead(access);
      const bolo = await ensureBolo(request.params.boloId);
      return { bolo };
    }
  );

  /** Create a person or vehicle BOLO linked to a character/vehicle. */
  app.post(
    "/v1/cad/bolos",
    async (request: FastifyRequest) => {
      const { access, context } = await requireCadAccess(request);
      requireBoloManage(access);

      const input = parseBoloBody(request.body, { requireCore: true });
      await ensureSubject(input.type!, input.characterId, input.vehicleId);

      const created = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(schema.cadBolos)
          .values({
            type: input.type!,
            characterId: input.type === "person" ? input.characterId! : null,
            vehicleId: input.type === "vehicle" ? input.vehicleId! : null,
            title: input.title!,
            description: input.description ?? null,
            reason: input.reason ?? null,
            expiresAt: input.expiresAt ?? null,
            createdByAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "bolo.created",
          objectType: "cad_bolo",
          objectId: row.id,
          metadata: { type: row.type, characterId: row.characterId, vehicleId: row.vehicleId, title: row.title }
        });

        return row;
      });

      const [withSubject] = await selectBolos(eq(schema.cadBolos.id, created.id));
      notifyCadEvent(access.community, "bolos", {
        title: `BOLO: ${created.title}`,
        description:
          `${created.type === "person" ? "Person" : "Vehicle"} BOLO issued.` +
          (created.description ? `\n${created.description}` : "") +
          (created.reason ? `\nReason: ${created.reason}` : ""),
        color: 0xed4245
      });
      return { bolo: mapBolo(withSubject) };
    }
  );

  /** Edit a BOLO's title/description/reason/expiry (not its subject). */
  app.patch(
    "/v1/cad/bolos/:boloId",
    async (request: FastifyRequest<{ Params: BoloParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireBoloManage(access);
      const current = await ensureBolo(request.params.boloId);

      const input = parseBoloBody(request.body, { requireCore: false });
      const patch: Partial<typeof schema.cadBolos.$inferInsert> = { updatedAt: new Date() };
      if (input.title !== undefined) patch.title = input.title;
      if (input.descriptionProvided) patch.description = input.description ?? null;
      if (input.reasonProvided) patch.reason = input.reason ?? null;
      if (input.expiresAtProvided) patch.expiresAt = input.expiresAt ?? null;

      await db.transaction(async (tx) => {
        await tx.update(schema.cadBolos).set(patch).where(eq(schema.cadBolos.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "bolo.updated",
          objectType: "cad_bolo",
          objectId: current.id,
          metadata: { changed: Object.keys(patch).filter((key) => key !== "updatedAt") }
        });
      });

      const [updated] = await selectBolos(eq(schema.cadBolos.id, current.id));
      return { bolo: mapBolo(updated) };
    }
  );

  /** Deactivate a BOLO (attributed; the alert + its history are kept). */
  app.post(
    "/v1/cad/bolos/:boloId/deactivate",
    async (request: FastifyRequest<{ Params: BoloParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireBoloManage(access);
      const current = await ensureBolo(request.params.boloId);
      if (!current.active) {
        throw validationError("This BOLO is already inactive");
      }

      await db.transaction(async (tx) => {
        const now = new Date();
        await tx
          .update(schema.cadBolos)
          .set({ active: false, deactivatedAt: now, deactivatedByAccountId: context.account.id, updatedAt: now })
          .where(eq(schema.cadBolos.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "bolo.deactivated",
          objectType: "cad_bolo",
          objectId: current.id,
          metadata: { type: current.type }
        });
      });

      const [updated] = await selectBolos(eq(schema.cadBolos.id, current.id));
      notifyCadEvent(access.community, "bolos", {
        title: `BOLO cleared: ${current.title}`,
        description: `${current.type === "person" ? "Person" : "Vehicle"} BOLO deactivated.`,
        color: 0x57f287
      });
      return { bolo: mapBolo(updated) };
    }
  );
}

// --- access + capability gates ------------------------------------------------

async function requireCadAccess(request: FastifyRequest) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  await requireCadModule("bolos");
  return { context, access };
}

function caps(access: CommunityAccess): CadCapabilities {
  return cadCapabilities(access.subject);
}

const canReadBolos = (c: CadCapabilities) => c.canManageBolos || c.canReadRecords;

/** Anyone who can read CAD records (or manage BOLOs) may read the BOLO board. */
function requireBoloRead(access: CommunityAccess) {
  if (!canReadBolos(caps(access))) throw forbidden();
}

function requireBoloManage(access: CommunityAccess) {
  if (!caps(access).canManageBolos) throw forbidden();
}

// --- queries ------------------------------------------------------------------

/** Active BOLOs out on any of these people or vehicles, for a member who may see them. */
export async function loadActiveBolos(
  access: CommunityAccess,
  subjects: { characterId: string; vehicleIds: string[] }
) {
  if (!(await seesBolos(access))) return [];
  const rows = await selectBolos(
    and(
      activeBoloFilter(),
      or(
        eq(schema.cadBolos.characterId, subjects.characterId),
        inArray(schema.cadBolos.vehicleId, subjects.vehicleIds)
      )
    ) as SQL
  );
  return rows.map(mapBolo);
}

/** A BOLO is effectively active while `active` and not past its (optional) expiry. */
export function activeBoloFilter(): SQL {
  return and(
    eq(schema.cadBolos.active, true),
    or(isNull(schema.cadBolos.expiresAt), gt(schema.cadBolos.expiresAt, new Date()))
  ) as SQL;
}

/** For a query over characters: whether a BOLO is out on them or on a vehicle of theirs. */
export function characterHasBolo() {
  const ownVehicles = db
    .select({ id: schema.vehicles.id })
    .from(schema.vehicles)
    .where(
      and(eq(schema.vehicles.characterId, schema.characters.id), isNull(schema.vehicles.archivedAt))
    );
  return hasActiveBolo(
    or(
      eq(schema.cadBolos.characterId, schema.characters.id),
      inArray(schema.cadBolos.vehicleId, ownVehicles)
    )
  );
}

/** For a query over vehicles joined to their owners: whether a BOLO is out on either. */
export function vehicleHasBolo() {
  return hasActiveBolo(
    or(
      eq(schema.cadBolos.characterId, schema.characters.id),
      eq(schema.cadBolos.vehicleId, schema.vehicles.id)
    )
  );
}

function hasActiveBolo(subject: SQL | undefined) {
  const bolo = db
    .select({ id: schema.cadBolos.id })
    .from(schema.cadBolos)
    .where(and(activeBoloFilter(), subject));
  return sql<boolean>`${exists(bolo)}`;
}

/** Whether this member sees BOLOs at all, with the community's modules as they are. */
export async function seesBolos(access: CommunityAccess): Promise<boolean> {
  return canReadBolos(caps(access)) && (await loadCadModules()).bolos;
}

const boloColumns = {
  bolo: schema.cadBolos,
  characterName: schema.characters.displayName,
  characterMembershipId: schema.characters.membershipId,
  ownerRobloxUserId: schema.platformAccounts.robloxUserId,
  ownerName: schema.platformAccounts.displayName,
  vehiclePlate: schema.vehicles.plate
};

type BoloRow = {
  bolo: typeof schema.cadBolos.$inferSelect;
  characterName: string | null;
  characterMembershipId: string | null;
  ownerRobloxUserId: string | null;
  ownerName: string | null;
  vehiclePlate: string | null;
};

/** Load BOLOs matching a filter, joining the linked character + owner / vehicle. */
async function selectBolos(where: SQL): Promise<BoloRow[]> {
  return db
    .select(boloColumns)
    .from(schema.cadBolos)
    .leftJoin(schema.characters, eq(schema.cadBolos.characterId, schema.characters.id))
    .leftJoin(
      schema.communityMemberships,
      eq(schema.characters.membershipId, schema.communityMemberships.id)
    )
    .leftJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .leftJoin(schema.vehicles, eq(schema.cadBolos.vehicleId, schema.vehicles.id))
    .where(where)
    .orderBy(desc(schema.cadBolos.active), desc(schema.cadBolos.createdAt))
    .limit(200);
}

/** Flatten a BOLO row into its API shape, deriving the effective expired flag + subject. */
function mapBolo(row: BoloRow) {
  const expired = row.bolo.active && row.bolo.expiresAt !== null && row.bolo.expiresAt <= new Date();
  return {
    ...row.bolo,
    expired,
    subject: {
      type: row.bolo.type,
      characterId: row.bolo.characterId,
      characterName: row.characterName,
      ownerRobloxUserId: row.ownerRobloxUserId,
      ownerName: row.ownerName,
      vehicleId: row.bolo.vehicleId,
      vehiclePlate: row.vehiclePlate
    }
  };
}

async function ensureBolo(boloId: string) {
  if (!isUuid(boloId)) {
    throw notFound("BOLO was not found");
  }
  const [row] = await selectBolos(eq(schema.cadBolos.id, boloId) as SQL);
  if (!row) {
    throw notFound("BOLO was not found");
  }
  return mapBolo(row);
}

/** Validate the BOLO's subject exists in the community and matches its type. */
async function ensureSubject(
  type: BoloType,
  characterId: string | undefined,
  vehicleId: string | undefined
) {
  if (type === "person") {
    if (!characterId) throw validationError("A person BOLO needs a characterId");
    const character = await db.query.characters.findFirst({
      where: eq(schema.characters.id, characterId)
    });
    if (!character || character.archivedAt) throw notFound("Character was not found");
    return;
  }

  if (!vehicleId) throw validationError("A vehicle BOLO needs a vehicleId");
  const vehicle = await db.query.vehicles.findFirst({
    where: eq(schema.vehicles.id, vehicleId)
  });
  if (!vehicle || vehicle.archivedAt) throw notFound("Vehicle was not found");
}

// --- body parsing -------------------------------------------------------------

interface BoloBody {
  type?: BoloType;
  characterId?: string;
  vehicleId?: string;
  title?: string;
  description?: string | null;
  descriptionProvided: boolean;
  reason?: string | null;
  reasonProvided: boolean;
  expiresAt?: Date | null;
  expiresAtProvided: boolean;
}

function parseBoloBody(body: unknown, opts: { requireCore: boolean }): BoloBody {
  const value = parseObject(body);
  const type = opts.requireCore ? parseBoloType(value.type) : undefined;

  return {
    type,
    characterId: type === "person" ? requireUuid(value.characterId, "characterId") : undefined,
    vehicleId: type === "vehicle" ? requireUuid(value.vehicleId, "vehicleId") : undefined,
    title:
      opts.requireCore || value.title !== undefined
        ? requiredString(value.title, "title", 1, 120)
        : undefined,
    description: optionalNullableString(value.description, "description", 2000),
    descriptionProvided: value.description !== undefined,
    reason: optionalNullableString(value.reason, "reason", 500),
    reasonProvided: value.reason !== undefined,
    expiresAt: parseOptionalDate(value.expiresAt, "expiresAt"),
    expiresAtProvided: value.expiresAt !== undefined
  };
}

function parseBoloType(value: unknown): BoloType {
  if (typeof value !== "string" || !(boloTypes as readonly string[]).includes(value)) {
    throw validationError(`type must be one of: ${boloTypes.join(", ")}`);
  }
  return value as BoloType;
}

function parseTypeQuery(value: unknown): BoloType | undefined {
  const type = optionalQueryString(value, "type", 10);
  return type === undefined ? undefined : parseBoloType(type);
}

/** A nullable optional date: `null` clears, `undefined` leaves unchanged. */
function parseOptionalDate(value: unknown, field: string): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw validationError(`${field} must be a valid date`);
  }
  return new Date(value);
}
