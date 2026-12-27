import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, ilike, isNull, ne } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { conflict, forbidden, notFound } from "../lib/errors";
import { loadFieldDefinitions, listFieldDefinitions, type FieldScope } from "../lib/field-definitions";
import {
  isUuid,
  optionalQueryString,
  parseObject,
  parseValues,
  requiredString,
  requireUuid
} from "../lib/parse";
import { normalizeFieldValues } from "../lib/record-schema";

interface VehicleParams {
  vehicleId: string;
}

interface VehicleListQuery {
  plate?: string;
  characterId?: string;
  membershipId?: string;
}

type Character = typeof schema.characters.$inferSelect;

export async function registerVehicleRoutes(app: FastifyInstance) {
  app.get(
    "/v1/vehicles",
    async (request: FastifyRequest<{ Querystring: VehicleListQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const canReadAll = hasCommunityPermission(access.subject, "cms.records.read");
      const plate = optionalQueryString(request.query.plate, "plate", 40);
      const characterFilter = optionalQueryString(request.query.characterId, "characterId", 36);
      const membershipFilter = optionalQueryString(request.query.membershipId, "membershipId", 36);

      const filters = [
        isNull(schema.vehicles.archivedAt),
        plate ? ilike(schema.vehicles.plate, `%${normalizePlate(plate)}%`) : undefined,
        characterFilter ? eq(schema.vehicles.characterId, requireUuid(characterFilter, "characterId")) : undefined,
        // Owner search: members are restricted to their own characters' vehicles;
        // staff with read can scope to one member or browse the whole community.
        canReadAll
          ? membershipFilter
            ? eq(schema.characters.membershipId, requireUuid(membershipFilter, "membershipId"))
            : undefined
          : eq(schema.characters.membershipId, access.membership.id)
      ].filter(Boolean);

      const [rows, fields] = await Promise.all([
        db
          .select({
            vehicle: schema.vehicles,
            character: {
              id: schema.characters.id,
              displayName: schema.characters.displayName,
              membershipId: schema.characters.membershipId
            }
          })
          .from(schema.vehicles)
          .innerJoin(schema.characters, eq(schema.vehicles.characterId, schema.characters.id))
          .where(and(...filters))
          .orderBy(desc(schema.vehicles.createdAt)),
        listFieldDefinitions(db, vehicleScope())
      ]);

      return {
        vehicles: rows.map((row) => ({ ...row.vehicle, character: row.character })),
        fields
      };
    }
  );

  app.post(
    "/v1/vehicles",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const input = parseVehicleBody(request.body, { requireCore: true });

      const vehicle = await applyVehicleCreate(access, {
        characterId: input.characterId!,
        plate: input.plate!,
        values: input.values
      });
      return { vehicle };
    }
  );

  app.get(
    "/v1/vehicles/:vehicleId",
    async (request: FastifyRequest<{ Params: VehicleParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const { vehicle, character } = await ensureVehicle(request.params.vehicleId);

      if (!ownsCharacter(access, character) && !hasCommunityPermission(access.subject, "cms.records.read")) {
        throw forbidden();
      }

      const fields = await listFieldDefinitions(db, vehicleScope());
      return {
        vehicle: {
          ...vehicle,
          character: { id: character.id, displayName: character.displayName, membershipId: character.membershipId }
        },
        fields
      };
    }
  );

  app.patch(
    "/v1/vehicles/:vehicleId",
    async (request: FastifyRequest<{ Params: VehicleParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const { vehicle: current, character } = await ensureVehicle(request.params.vehicleId);

      const onBehalf = !ownsCharacter(access, character);
      if (onBehalf) {
        requireRecordsManage(access);
      }

      const input = parseVehicleBody(request.body, { requireCore: false });
      const scope = vehicleScope();

      const vehicle = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.vehicles.$inferInsert> = { updatedAt: new Date() };
        if (input.plate !== undefined) {
          const plate = normalizePlate(input.plate);
          await ensurePlateAvailable(tx, plate, current.id);
          patch.plate = plate;
        }
        if (input.valuesProvided) {
          const definitions = await loadFieldDefinitions(tx, scope);
          patch.values = normalizeFieldValues(definitions, input.values);
        }

        const [updated] = await tx
          .update(schema.vehicles)
          .set(patch)
          .where(eq(schema.vehicles.id, current.id))
          .returning();

        if (onBehalf) {
          await writeAudit(tx, {
            actorAccountId: context.account.id,
            area: "record",
            action: "vehicle.updated",
            objectType: "vehicle",
            objectId: updated.id,
            metadata: { characterId: character.id, previous: current, next: updated }
          });
        }

        return updated;
      });

      return { vehicle };
    }
  );

  app.delete(
    "/v1/vehicles/:vehicleId",
    async (request: FastifyRequest<{ Params: VehicleParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const { vehicle: current, character } = await ensureVehicle(request.params.vehicleId);

      const onBehalf = !ownsCharacter(access, character);
      if (onBehalf) {
        requireRecordsManage(access);
      }

      await db.transaction(async (tx) => {
        await tx
          .update(schema.vehicles)
          .set({
            archivedAt: new Date(),
            archivedByAccountId: context.account.id,
            updatedAt: new Date()
          })
          .where(eq(schema.vehicles.id, current.id));

        if (onBehalf) {
          await writeAudit(tx, {
            actorAccountId: context.account.id,
            area: "record",
            action: "vehicle.archived",
            objectType: "vehicle",
            objectId: current.id,
            metadata: { characterId: character.id, vehicle: current }
          });
        }
      });

      return { ok: true };
    }
  );
}

/**
 * Register a vehicle with the HTTP route's rules: the character's owner
 * registers freely; staff (`cms.records.manage`) register on others' characters,
 * audited. Plate is normalized and must be unique in the community. Shared by
 * the vehicle routes and the bot's internal Discord routes.
 */
export async function applyVehicleCreate(
  access: CommunityAccess,
  input: { characterId: string; plate: string; values: Record<string, unknown> }
) {
  const actorAccountId = access.membership.accountId;
  const character = await ensureCharacter(input.characterId);
  const onBehalf = !ownsCharacter(access, character);
  if (onBehalf) {
    requireRecordsManage(access);
  }

  const plate = normalizePlate(input.plate);
  await ensurePlateAvailable(db, plate);
  const scope = vehicleScope();

  return db.transaction(async (tx) => {
    const definitions = await loadFieldDefinitions(tx, scope);
    const values = normalizeFieldValues(definitions, input.values);

    const [created] = await tx
      .insert(schema.vehicles)
      .values({
        characterId: character.id,
        plate,
        values,
        createdByAccountId: actorAccountId
      })
      .returning();

    if (onBehalf) {
      await writeAudit(tx, {
        actorAccountId,
        area: "record",
        action: "vehicle.created",
        objectType: "vehicle",
        objectId: created.id,
        metadata: { characterId: character.id, vehicle: created }
      });
    }

    return created;
  });
}

/** The vehicle field-definition scope, for the bot's quick-create modal. */
export function vehicleFieldScope(): FieldScope {
  return vehicleScope();
}

function vehicleScope(): FieldScope {
  return { recordType: "vehicle", targetId: null };
}

/** Plates are stored uppercased + trimmed so uniqueness/search are case-insensitive. */
function normalizePlate(value: string) {
  return value.trim().toUpperCase();
}

function ownsCharacter(access: CommunityAccess, character: Character) {
  return character.membershipId === access.membership.id;
}

function requireRecordsManage(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.records.manage")) {
    throw forbidden();
  }
}

async function ensureCharacter(characterId: string) {
  const character = await db.query.characters.findFirst({
    where: eq(schema.characters.id, characterId)
  });

  if (!character || character.archivedAt) {
    throw notFound("Character was not found");
  }

  return character;
}

async function ensureVehicle(vehicleId: string) {
  if (!isUuid(vehicleId)) {
    throw notFound("Vehicle was not found");
  }

  const row = await db
    .select({ vehicle: schema.vehicles, character: schema.characters })
    .from(schema.vehicles)
    .innerJoin(schema.characters, eq(schema.vehicles.characterId, schema.characters.id))
    .where(eq(schema.vehicles.id, vehicleId))
    .limit(1);

  if (!row[0] || row[0].vehicle.archivedAt) {
    throw notFound("Vehicle was not found");
  }

  return row[0];
}

async function ensurePlateAvailable(tx: DbExecutor, plate: string, excludeId?: string) {
  const existing = await tx.query.vehicles.findFirst({
    where: and(
      eq(schema.vehicles.plate, plate),
      isNull(schema.vehicles.archivedAt),
      excludeId ? ne(schema.vehicles.id, excludeId) : undefined
    )
  });

  if (existing) {
    throw conflict(`Plate ${plate} is already registered in this community`);
  }
}

interface VehicleBody {
  characterId?: string;
  plate?: string;
  values: Record<string, unknown>;
  valuesProvided: boolean;
}

function parseVehicleBody(body: unknown, opts: { requireCore: boolean }): VehicleBody {
  const value = parseObject(body);

  return {
    characterId: opts.requireCore
      ? requireUuid(value.characterId, "characterId")
      : undefined,
    plate:
      opts.requireCore || value.plate !== undefined
        ? requiredString(value.plate, "plate", 1, 16)
        : undefined,
    values: parseValues(value),
    valuesProvided: value.values !== undefined
  };
}
