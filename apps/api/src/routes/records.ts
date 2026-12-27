import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { hasCommunityPermission } from "@openten8/permissions";
import { citationStatuses, warrantStatuses, type CivilianRecordStatus } from "@openten8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound, validationError } from "../lib/errors";
import { listFieldDefinitions, loadFieldDefinitions, type FieldScope } from "../lib/field-definitions";
import { isUuid, optionalQueryString, parseObject, parseValues, requireUuid } from "../lib/parse";
import { notifyCadEvent } from "../lib/discord-notify";
import { resolveLookups } from "../lib/record-lookups";
import { normalizeFieldValues } from "../lib/record-schema";

/** The first-class record types this route serves (subject is a character). */
const CIVILIAN_RECORD_TYPES = ["citation", "warrant", "arrest"] as const;
type CivilianRecordType = (typeof CIVILIAN_RECORD_TYPES)[number];

interface RecordTypeParams {
  recordType: string;
}

interface RecordParams extends RecordTypeParams {
  recordId: string;
}

interface RecordListQuery {
  characterId?: string;
  membershipId?: string;
  status?: string;
}

export async function registerRecordRoutes(app: FastifyInstance) {
  app.get(
    "/v1/records/:recordType",
    async (request: FastifyRequest<{ Params: RecordTypeParams; Querystring: RecordListQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const recordType = parseRecordType(request.params.recordType);

      const canReadAll = hasCommunityPermission(access.subject, "cms.records.read");
      const characterFilter = optionalQueryString(request.query.characterId, "characterId", 36);
      const membershipFilter = optionalQueryString(request.query.membershipId, "membershipId", 36);
      const status = parseStatusQuery(request.query.status, recordType);

      const filters = [
        eq(schema.civilianRecords.recordType, recordType),
        characterFilter ? eq(schema.civilianRecords.characterId, requireUuid(characterFilter, "characterId")) : undefined,
        status ? eq(schema.civilianRecords.status, status) : undefined,
        canReadAll
          ? membershipFilter
            ? eq(schema.characters.membershipId, requireUuid(membershipFilter, "membershipId"))
            : undefined
          : eq(schema.characters.membershipId, access.membership.id)
      ].filter(Boolean);

      const [rows, fields] = await Promise.all([
        db
          .select({
            record: schema.civilianRecords,
            character: {
              id: schema.characters.id,
              displayName: schema.characters.displayName,
              membershipId: schema.characters.membershipId
            }
          })
          .from(schema.civilianRecords)
          .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
          .where(and(...filters))
          .orderBy(desc(schema.civilianRecords.occurredAt)),
        listFieldDefinitions(db, recordScope(recordType))
      ]);

      return {
        records: rows.map((row) => ({ ...row.record, character: row.character })),
        fields
      };
    }
  );

  app.post(
    "/v1/records/:recordType",
    async (request: FastifyRequest<{ Params: RecordTypeParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const recordType = parseRecordType(request.params.recordType);
      requireRecordsManage(access);

      const input = parseCreateRecordBody(request.body, recordType);
      const record = await applyRecordCreate(access, recordType, input);
      return { record };
    }
  );

  app.get(
    "/v1/records/:recordType/:recordId",
    async (request: FastifyRequest<{ Params: RecordParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const recordType = parseRecordType(request.params.recordType);
      const { record, character } = await ensureRecord(recordType, request.params.recordId);

      if (character.membershipId !== access.membership.id && !hasCommunityPermission(access.subject, "cms.records.read")) {
        throw forbidden();
      }

      const fields = await listFieldDefinitions(db, recordScope(recordType));
      return {
        record: {
          ...record,
          character: { id: character.id, displayName: character.displayName, membershipId: character.membershipId }
        },
        fields
      };
    }
  );

  app.patch(
    "/v1/records/:recordType/:recordId",
    async (request: FastifyRequest<{ Params: RecordParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const recordType = parseRecordType(request.params.recordType);
      requireRecordsManage(access);

      const { record: current } = await ensureRecord(recordType, request.params.recordId);
      const input = parseUpdateRecordBody(request.body, recordType);
      if (input.changedFields.length === 0) {
        throw validationError("At least one field must be provided");
      }

      const scope = recordScope(recordType);

      const record = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.civilianRecords.$inferInsert> = { updatedAt: new Date() };
        if (input.status !== undefined) patch.status = input.status;
        if (input.occurredAt !== undefined) patch.occurredAt = input.occurredAt;
        if (input.valuesProvided) {
          const definitions = await loadFieldDefinitions(tx, scope);
          // Validate lookup references on edit, but don't re-run auto-fill.
          await resolveLookups(tx, definitions, input.values, false);
          patch.values = normalizeFieldValues(definitions, input.values);
        }

        const [updated] = await tx
          .update(schema.civilianRecords)
          .set(patch)
          .where(eq(schema.civilianRecords.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "record.updated",
          objectType: recordType,
          objectId: updated.id,
          metadata: { recordType, changedFields: input.changedFields, previous: current, next: updated }
        });

        return updated;
      });

      return { record };
    }
  );
}

function recordScope(recordType: CivilianRecordType): FieldScope {
  return { recordType, targetId: null };
}

function parseRecordType(value: string): CivilianRecordType {
  if (!(CIVILIAN_RECORD_TYPES as readonly string[]).includes(value)) {
    throw notFound("Record type was not found");
  }
  return value as CivilianRecordType;
}

/** Validate a civilian record type ref from outside this module (bot commands). */
export function parseCivilianRecordType(value: string): CivilianRecordType {
  return parseRecordType(value);
}

/** The record-type field scope, for the bot's quick-create modal. */
export function civilianRecordFieldScope(recordType: string): FieldScope {
  return recordScope(parseRecordType(recordType));
}

/**
 * Create a civilian record with the HTTP route's rules (`cms.records.manage`,
 * dataset-bound lookups, schema validation, audit). Shared by the record routes
 * and the bot's internal Discord routes; the actor is `access`'s member.
 */
export async function applyRecordCreate(
  access: CommunityAccess,
  recordType: CivilianRecordType,
  input: {
    characterId: string;
    status?: CivilianRecordStatus | null;
    occurredAt?: Date;
    values: Record<string, unknown>;
  }
) {
  requireRecordsManage(access);
  const actorAccountId = access.membership.accountId;
  const status = input.status ?? initialStatus(recordType);

  const character = await ensureCharacter(input.characterId);
  const scope = recordScope(recordType);

  const record = await db.transaction(async (tx) => {
    const definitions = await loadFieldDefinitions(tx, scope);

    // Lookup fields are validated against their bound dataset; on creation the
    // configured auto-fill mapping seeds editable starting values that the
    // caller's own values override.
    const autoFill = await resolveLookups(tx, definitions, input.values, true);
    const values = normalizeFieldValues(definitions, { ...autoFill, ...input.values });

    const [created] = await tx
      .insert(schema.civilianRecords)
      .values({
        recordType,
        characterId: character.id,
        status,
        occurredAt: input.occurredAt ?? undefined,
        issuedByAccountId: actorAccountId,
        values
      })
      .returning();

    await writeAudit(tx, {
      actorAccountId,
      area: "record",
      action: "record.created",
      objectType: recordType,
      objectId: created.id,
      metadata: { recordType, characterId: character.id, record: created }
    });

    return created;
  });

  const issuer =
    access.membership.displayName ?? access.membership.robloxUsername ?? "a staff member";
  notifyCadEvent(access.community, "records", {
    title: `${recordType.charAt(0).toUpperCase()}${recordType.slice(1)} filed`,
    description: `Against **${character.displayName}** — by ${issuer}.`
  });

  return record;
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

async function ensureRecord(recordType: CivilianRecordType, recordId: string) {
  if (!isUuid(recordId)) {
    throw notFound("Record was not found");
  }

  const row = await db
    .select({ record: schema.civilianRecords, character: schema.characters })
    .from(schema.civilianRecords)
    .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
    .where(
      and(
        eq(schema.civilianRecords.id, recordId),
        eq(schema.civilianRecords.recordType, recordType)
      )
    )
    .limit(1);

  if (!row[0]) {
    throw notFound("Record was not found");
  }

  return row[0];
}

/** Valid status values for a record type; arrests have no status lifecycle. */
function statusesFor(recordType: CivilianRecordType): readonly string[] {
  if (recordType === "citation") return citationStatuses;
  if (recordType === "warrant") return warrantStatuses;
  return [];
}

/** Status a record opens in (the CAD lifecycle tasks layer transitions on top). */
function initialStatus(recordType: CivilianRecordType): CivilianRecordStatus | null {
  if (recordType === "citation") return "issued";
  if (recordType === "warrant") return "active";
  return null;
}

interface CreateRecordBody {
  characterId: string;
  status: CivilianRecordStatus | null;
  occurredAt?: Date;
  values: Record<string, unknown>;
}

function parseCreateRecordBody(body: unknown, recordType: CivilianRecordType): CreateRecordBody {
  const value = parseObject(body);
  return {
    characterId: requireUuid(value.characterId, "characterId"),
    status: parseStatus(value.status, recordType) ?? initialStatus(recordType),
    occurredAt: parseOptionalDate(value.occurredAt, "occurredAt"),
    values: parseValues(value)
  };
}

interface UpdateRecordBody {
  status?: CivilianRecordStatus;
  occurredAt?: Date;
  values: Record<string, unknown>;
  valuesProvided: boolean;
  changedFields: string[];
}

function parseUpdateRecordBody(body: unknown, recordType: CivilianRecordType): UpdateRecordBody {
  const value = parseObject(body);
  const changedFields: string[] = [];

  const status = parseStatus(value.status, recordType);
  if (status !== undefined) changedFields.push("status");

  const occurredAt = parseOptionalDate(value.occurredAt, "occurredAt");
  if (occurredAt !== undefined) changedFields.push("occurredAt");

  const valuesProvided = value.values !== undefined;
  if (valuesProvided) changedFields.push("values");

  return {
    status,
    occurredAt,
    values: parseValues(value),
    valuesProvided,
    changedFields
  };
}

function parseStatus(value: unknown, recordType: CivilianRecordType): CivilianRecordStatus | undefined {
  if (value === undefined) return undefined;
  const allowed = statusesFor(recordType);
  if (allowed.length === 0) {
    throw validationError(`${recordType} records don't have a status`);
  }
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw validationError(`status must be one of: ${allowed.join(", ")}`);
  }
  return value as CivilianRecordStatus;
}

function parseStatusQuery(
  value: unknown,
  recordType: CivilianRecordType
): CivilianRecordStatus | undefined {
  const status = optionalQueryString(value, "status", 20);
  if (status === undefined) return undefined;
  const allowed = statusesFor(recordType);
  if (!allowed.includes(status)) {
    throw validationError(`status must be one of: ${allowed.join(", ")}`);
  }
  return status as CivilianRecordStatus;
}

function parseOptionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw validationError(`${field} must be a valid date`);
  }
  return new Date(value);
}
