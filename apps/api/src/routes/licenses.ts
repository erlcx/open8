import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import { licenseStatuses, type AuditActionType, type LicenseStatus } from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { blocked, forbidden, notFound, validationError } from "../lib/errors";
import {
  createFieldDefinition,
  deleteFieldDefinition,
  ensureFieldDefinition,
  listFieldDefinitions,
  loadFieldDefinitions,
  parseCreateFieldBody,
  parseReorderBody,
  parseUpdateFieldBody,
  reorderFieldDefinitions,
  updateFieldDefinition,
  type FieldScope
} from "../lib/field-definitions";
import {
  isUuid,
  optionalNullableString,
  optionalQueryString,
  parseObject,
  parseValues,
  requiredString,
  requireUuid
} from "../lib/parse";
import { normalizeFieldValues } from "../lib/record-schema";
import { uniqueSlug } from "../lib/slug";

interface LicenseTypeParams {
  typeRef: string;
}

interface LicenseTypeFieldParams extends LicenseTypeParams {
  fieldId: string;
}

interface LicenseParams {
  licenseId: string;
}

interface LicenseListQuery {
  characterId?: string;
  membershipId?: string;
  licenseTypeId?: string;
  status?: string;
}

type LicenseType = typeof schema.licenseTypes.$inferSelect;

export async function registerLicenseRoutes(app: FastifyInstance) {
  // --- license type definitions (the owner-authored record types) ----------

  app.get(
    "/v1/license-types",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!canReadLicenseTypes(access)) {
        throw forbidden();
      }

      // The field count comes back with the list so the catalog page can say what
      // each type actually captures, instead of being a one-column table of names.
      const types = await db
        .select({
          licenseType: schema.licenseTypes,
          fieldCount: sql<number>`count(${schema.recordFieldDefinitions.id})::int`
        })
        .from(schema.licenseTypes)
        .leftJoin(
          schema.recordFieldDefinitions,
          and(
            eq(schema.recordFieldDefinitions.recordType, "license_type"),
            eq(schema.recordFieldDefinitions.targetId, schema.licenseTypes.id)
          )
        )
        .where(isNull(schema.licenseTypes.archivedAt))
        .groupBy(schema.licenseTypes.id)
        .orderBy(schema.licenseTypes.name);

      return {
        licenseTypes: types.map((row) => ({ ...row.licenseType, fieldCount: row.fieldCount }))
      };
    }
  );

  app.post(
    "/v1/license-types",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireSchemaManage(access);

      const input = parseLicenseTypeBody(request.body, { requireName: true });

      const licenseType = await db.transaction(async (tx) => {
        const slug = await uniqueSlug(input.name!, (candidate) =>
          licenseTypeSlugTaken(tx, candidate)
        );

        const [created] = await tx
          .insert(schema.licenseTypes)
          .values({
            name: input.name!,
            slug,
            description: input.description ?? null
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "license_type.created",
          objectType: "license_type",
          objectId: created.id,
          metadata: { licenseType: created }
        });

        return created;
      });

      return { licenseType };
    }
  );

  app.get(
    "/v1/license-types/:typeRef",
    async (request: FastifyRequest<{ Params: LicenseTypeParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!canReadLicenseTypes(access)) {
        throw forbidden();
      }

      const licenseType = await ensureLicenseType(request.params.typeRef);
      const fields = await listFieldDefinitions(db, licenseTypeScope(licenseType));
      return { licenseType: { ...licenseType, fields } };
    }
  );

  app.patch(
    "/v1/license-types/:typeRef",
    async (request: FastifyRequest<{ Params: LicenseTypeParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireSchemaManage(access);

      const current = await ensureLicenseType(request.params.typeRef);
      const input = parseLicenseTypeBody(request.body, { requireName: false });
      if (input.changedFields.length === 0) {
        throw validationError("At least one field must be provided");
      }

      const patch: Partial<typeof schema.licenseTypes.$inferInsert> = { updatedAt: new Date() };
      if (input.name !== undefined) {
        patch.name = input.name;
        if (input.name !== current.name) {
          patch.slug = await uniqueSlug(input.name, (candidate) =>
            licenseTypeSlugTaken(db, candidate, current.id)
          );
        }
      }
      if (input.descriptionProvided) {
        patch.description = input.description ?? null;
      }

      const licenseType = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.licenseTypes)
          .set(patch)
          .where(eq(schema.licenseTypes.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "license_type.updated",
          objectType: "license_type",
          objectId: updated.id,
          metadata: { changedFields: input.changedFields, previous: current, next: updated }
        });

        return updated;
      });

      return { licenseType };
    }
  );

  app.delete(
    "/v1/license-types/:typeRef",
    async (request: FastifyRequest<{ Params: LicenseTypeParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireSchemaManage(access);

      const current = await ensureLicenseType(request.params.typeRef);

      // Soft archive so already-issued licenses keep their type reference.
      await db.transaction(async (tx) => {
        await tx
          .update(schema.licenseTypes)
          .set({
            archivedAt: new Date(),
            archivedByAccountId: context.account.id,
            updatedAt: new Date()
          })
          .where(eq(schema.licenseTypes.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "license_type.archived",
          objectType: "license_type",
          objectId: current.id,
          metadata: { licenseType: current }
        });
      });

      return { ok: true };
    }
  );

  // --- license type field schema (same engine as record types/datasets) ----

  app.post(
    "/v1/license-types/:typeRef/fields",
    async (request: FastifyRequest<{ Params: LicenseTypeParams }>) => {
      const { context, licenseType } = await requireLicenseTypeManage(request);
      const input = parseCreateFieldBody(request.body);

      const field = await db.transaction(async (tx) => {
        const created = await createFieldDefinition(tx, licenseTypeScope(licenseType), input);
        await writeFieldAudit(tx, context.account.id, licenseType.id, {
          action: "record_schema.field_created",
          fieldId: created.id,
          metadata: { field: created }
        });
        return created;
      });

      return { field };
    }
  );

  app.patch(
    "/v1/license-types/:typeRef/fields/:fieldId",
    async (request: FastifyRequest<{ Params: LicenseTypeFieldParams }>) => {
      const { context, licenseType } = await requireLicenseTypeManage(request);
      const current = await ensureFieldDefinition(db, licenseTypeScope(licenseType), request.params.fieldId);
      const input = parseUpdateFieldBody(request.body, current.type);
      if (input.changedFields.length === 0) {
        throw validationError("At least one field property must be provided");
      }

      const field = await db.transaction(async (tx) => {
        const updated = await updateFieldDefinition(tx, current, input.values);
        await writeFieldAudit(tx, context.account.id, licenseType.id, {
          action: "record_schema.field_updated",
          fieldId: updated.id,
          metadata: { changedFields: input.changedFields, previous: current, next: updated }
        });
        return updated;
      });

      return { field };
    }
  );

  app.delete(
    "/v1/license-types/:typeRef/fields/:fieldId",
    async (request: FastifyRequest<{ Params: LicenseTypeFieldParams }>) => {
      const { context, licenseType } = await requireLicenseTypeManage(request);
      const current = await ensureFieldDefinition(db, licenseTypeScope(licenseType), request.params.fieldId);
      if (current.system) {
        throw blocked("Built-in fields can't be deleted");
      }

      await db.transaction(async (tx) => {
        await deleteFieldDefinition(tx, current.id);
        await writeFieldAudit(tx, context.account.id, licenseType.id, {
          action: "record_schema.field_deleted",
          fieldId: current.id,
          metadata: { field: current }
        });
      });

      return { ok: true };
    }
  );

  app.post(
    "/v1/license-types/:typeRef/fields/reorder",
    async (request: FastifyRequest<{ Params: LicenseTypeParams }>) => {
      const { context, licenseType } = await requireLicenseTypeManage(request);
      const orderedIds = parseReorderBody(request.body);

      const fields = await db.transaction(async (tx) => {
        const reordered = await reorderFieldDefinitions(tx, licenseTypeScope(licenseType), orderedIds);
        await writeFieldAudit(tx, context.account.id, licenseType.id, {
          action: "record_schema.fields_reordered",
          fieldId: orderedIds[0] ?? null,
          metadata: { order: orderedIds }
        });
        return reordered;
      });

      return { fields };
    }
  );

  // --- license issuance (instances held by characters) ----------------------

  app.get(
    "/v1/licenses",
    async (request: FastifyRequest<{ Querystring: LicenseListQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const canReadAll = hasCommunityPermission(access.subject, "cms.records.read");
      const characterFilter = optionalQueryString(request.query.characterId, "characterId", 36);
      const membershipFilter = optionalQueryString(request.query.membershipId, "membershipId", 36);
      const typeFilter = optionalQueryString(request.query.licenseTypeId, "licenseTypeId", 36);
      const status = parseStatusQuery(request.query.status);

      const filters = [
        characterFilter ? eq(schema.licenses.characterId, requireUuid(characterFilter, "characterId")) : undefined,
        typeFilter ? eq(schema.licenses.licenseTypeId, requireUuid(typeFilter, "licenseTypeId")) : undefined,
        canReadAll
          ? membershipFilter
            ? eq(schema.characters.membershipId, requireUuid(membershipFilter, "membershipId"))
            : undefined
          : eq(schema.characters.membershipId, access.membership.id)
      ].filter(Boolean);

      const rows = await db
        .select({
          license: schema.licenses,
          licenseTypeName: schema.licenseTypes.name,
          character: {
            id: schema.characters.id,
            displayName: schema.characters.displayName,
            membershipId: schema.characters.membershipId
          }
        })
        .from(schema.licenses)
        .innerJoin(schema.characters, eq(schema.licenses.characterId, schema.characters.id))
        .innerJoin(schema.licenseTypes, eq(schema.licenses.licenseTypeId, schema.licenseTypes.id))
        .where(and(...filters))
        .orderBy(desc(schema.licenses.issuedAt));

      return {
        licenses: rows
          .map((row) => ({
            ...withCurrentStatus(row.license),
            licenseTypeName: row.licenseTypeName,
            character: row.character
          }))
          .filter((license) => !status || license.status === status)
      };
    }
  );

  app.post(
    "/v1/licenses",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireRecordsManage(access);

      const input = parseIssueBody(request.body);
      const [licenseType, character] = await Promise.all([
        ensureLicenseTypeById(input.licenseTypeId),
        ensureCharacter(input.characterId)
      ]);

      const license = await db.transaction(async (tx) => {
        const definitions = await loadFieldDefinitions(tx, licenseTypeScope(licenseType));
        const values = normalizeFieldValues(definitions, input.values);

        const [created] = await tx
          .insert(schema.licenses)
          .values({
            licenseTypeId: licenseType.id,
            characterId: character.id,
            status: input.status ?? "active",
            values,
            issuedByAccountId: context.account.id,
            expiresAt: input.expiresAt ?? null
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "license.issued",
          objectType: "license",
          objectId: created.id,
          metadata: { licenseTypeId: licenseType.id, characterId: character.id, license: created }
        });

        return created;
      });

      return { license: withCurrentStatus(license) };
    }
  );

  app.get(
    "/v1/licenses/:licenseId",
    async (request: FastifyRequest<{ Params: LicenseParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const { license, character, licenseType } = await ensureLicense(request.params.licenseId);

      if (character.membershipId !== access.membership.id && !hasCommunityPermission(access.subject, "cms.records.read")) {
        throw forbidden();
      }

      const fields = await listFieldDefinitions(db, licenseTypeScope(licenseType));
      return {
        license: {
          ...withCurrentStatus(license),
          licenseTypeName: licenseType.name,
          character: { id: character.id, displayName: character.displayName, membershipId: character.membershipId }
        },
        fields
      };
    }
  );

  app.patch(
    "/v1/licenses/:licenseId",
    async (request: FastifyRequest<{ Params: LicenseParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireRecordsManage(access);

      const { license: current, licenseType } = await ensureLicense(request.params.licenseId);
      if (current.status === "revoked") {
        throw blocked("A revoked license can't be edited");
      }

      const input = parseUpdateLicenseBody(request.body);
      if (input.changedFields.length === 0) {
        throw validationError("At least one field must be provided");
      }

      const license = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.licenses.$inferInsert> = { updatedAt: new Date() };
        // Sending back the "expired" we worked out isn't a decision to expire it: a later
        // date alone should renew the license.
        if (input.status !== undefined && input.status !== withCurrentStatus(current).status) {
          patch.status = input.status;
        }
        if (input.expiresAtProvided) patch.expiresAt = input.expiresAt ?? null;
        if (input.valuesProvided) {
          const definitions = await loadFieldDefinitions(tx, licenseTypeScope(licenseType));
          patch.values = normalizeFieldValues(definitions, input.values);
        }

        const [updated] = await tx
          .update(schema.licenses)
          .set(patch)
          .where(eq(schema.licenses.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "license.updated",
          objectType: "license",
          objectId: updated.id,
          metadata: { changedFields: input.changedFields, previous: current, next: updated }
        });

        return updated;
      });

      return { license: withCurrentStatus(license) };
    }
  );

  app.post(
    "/v1/licenses/:licenseId/revoke",
    async (request: FastifyRequest<{ Params: LicenseParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireRecordsManage(access);

      const { license: current } = await ensureLicense(request.params.licenseId);
      if (current.status === "revoked") {
        throw blocked("This license is already revoked");
      }

      const reason = parseReason(request.body);

      const license = await db.transaction(async (tx) => {
        const now = new Date();
        const [updated] = await tx
          .update(schema.licenses)
          .set({
            status: "revoked",
            revokedAt: now,
            revokedByAccountId: context.account.id,
            updatedAt: now
          })
          .where(eq(schema.licenses.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "license.revoked",
          objectType: "license",
          objectId: updated.id,
          reason,
          metadata: { previousStatus: current.status }
        });

        return updated;
      });

      return { license: withCurrentStatus(license) };
    }
  );
}

/** Nothing runs when a license expires, so work it out from the date. */
function withCurrentStatus(license: typeof schema.licenses.$inferSelect) {
  const expired = license.status === "active" && license.expiresAt && license.expiresAt < new Date();
  return expired ? { ...license, status: "expired" as const } : license;
}

function licenseTypeScope(licenseType: LicenseType): FieldScope {
  return { recordType: "license_type", targetId: licenseType.id };
}

/** Reading the license-type catalog is allowed to schema or record readers. */
function canReadLicenseTypes(access: CommunityAccess) {
  return (
    hasCommunityPermission(access.subject, "cms.records.schema.read") ||
    hasCommunityPermission(access.subject, "cms.records.read")
  );
}

function requireSchemaManage(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.records.schema.manage")) {
    throw forbidden();
  }
}

function requireRecordsManage(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.records.manage")) {
    throw forbidden();
  }
}

/** Shared guard for the license-type field-schema routes. */
async function requireLicenseTypeManage(request: FastifyRequest<{ Params: LicenseTypeParams }>) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  requireSchemaManage(access);
  const licenseType = await ensureLicenseType(request.params.typeRef);
  return { context, access, licenseType };
}

async function ensureLicenseType(ref: string) {
  const licenseType = await db.query.licenseTypes.findFirst({
    where: isUuid(ref) ? eq(schema.licenseTypes.id, ref) : eq(schema.licenseTypes.slug, ref)
  });

  if (!licenseType || licenseType.archivedAt) {
    throw notFound("License type was not found");
  }

  return licenseType;
}

async function ensureLicenseTypeById(licenseTypeId: string) {
  const licenseType = await db.query.licenseTypes.findFirst({
    where: eq(schema.licenseTypes.id, licenseTypeId)
  });

  if (!licenseType || licenseType.archivedAt) {
    throw notFound("License type was not found");
  }

  return licenseType;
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

async function ensureLicense(licenseId: string) {
  if (!isUuid(licenseId)) {
    throw notFound("License was not found");
  }

  const row = await db
    .select({
      license: schema.licenses,
      character: schema.characters,
      licenseType: schema.licenseTypes
    })
    .from(schema.licenses)
    .innerJoin(schema.characters, eq(schema.licenses.characterId, schema.characters.id))
    .innerJoin(schema.licenseTypes, eq(schema.licenses.licenseTypeId, schema.licenseTypes.id))
    .where(eq(schema.licenses.id, licenseId))
    .limit(1);

  if (!row[0]) {
    throw notFound("License was not found");
  }

  return row[0];
}

async function licenseTypeSlugTaken(tx: DbExecutor, slug: string, excludeId?: string) {
  const existing = await tx.query.licenseTypes.findFirst({
    where: and(
      eq(schema.licenseTypes.slug, slug),
      excludeId ? ne(schema.licenseTypes.id, excludeId) : undefined
    )
  });
  return Boolean(existing);
}

async function writeFieldAudit(
  tx: Pick<typeof db, "insert">,
  actorAccountId: string,
  licenseTypeId: string,
  input: { action: AuditActionType; fieldId: string | null; metadata: Record<string, unknown> }
) {
  await writeAudit(tx, {
    actorAccountId,
    area: "record_schema",
    action: input.action,
    objectType: "record_field_definition",
    objectId: input.fieldId,
    metadata: { recordType: "license_type", licenseTypeId, ...input.metadata }
  });
}

interface LicenseTypeBody {
  name?: string;
  description?: string | null;
  descriptionProvided: boolean;
  changedFields: string[];
}

function parseLicenseTypeBody(body: unknown, opts: { requireName: boolean }): LicenseTypeBody {
  const value = parseObject(body);
  const changedFields: string[] = [];

  let name: string | undefined;
  if (opts.requireName || value.name !== undefined) {
    name = requiredString(value.name, "name", 2, 120);
    changedFields.push("name");
  }

  const descriptionProvided = value.description !== undefined;
  const description = descriptionProvided
    ? optionalNullableString(value.description, "description", 1000) ?? null
    : undefined;
  if (descriptionProvided) changedFields.push("description");

  return { name, description, descriptionProvided, changedFields };
}

interface IssueBody {
  licenseTypeId: string;
  characterId: string;
  status?: LicenseStatus;
  expiresAt?: Date | null;
  values: Record<string, unknown>;
}

function parseIssueBody(body: unknown): IssueBody {
  const value = parseObject(body);
  return {
    licenseTypeId: requireUuid(value.licenseTypeId, "licenseTypeId"),
    characterId: requireUuid(value.characterId, "characterId"),
    // A license is issued active by default; suspended is also a valid initial state.
    status: parseStatus(value.status, ["active", "suspended"]),
    expiresAt: parseOptionalDate(value.expiresAt, "expiresAt") ?? null,
    values: parseValues(value)
  };
}

interface UpdateLicenseBody {
  status?: LicenseStatus;
  expiresAt?: Date | null;
  expiresAtProvided: boolean;
  values: Record<string, unknown>;
  valuesProvided: boolean;
  changedFields: string[];
}

function parseUpdateLicenseBody(body: unknown): UpdateLicenseBody {
  const value = parseObject(body);
  const changedFields: string[] = [];

  // Revocation goes through the dedicated revoke route so it captures the actor
  // and timestamp; only non-terminal statuses are settable here.
  const status = parseStatus(value.status, ["active", "suspended", "expired"]);
  if (status !== undefined) changedFields.push("status");

  const expiresAtProvided = value.expiresAt !== undefined;
  const expiresAt = expiresAtProvided ? parseOptionalDate(value.expiresAt, "expiresAt") : undefined;
  if (expiresAtProvided) changedFields.push("expiresAt");

  const valuesProvided = value.values !== undefined;
  if (valuesProvided) changedFields.push("values");

  return {
    status,
    expiresAt,
    expiresAtProvided,
    values: parseValues(value),
    valuesProvided,
    changedFields
  };
}

function parseStatus(value: unknown, allowed: LicenseStatus[]): LicenseStatus | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !allowed.includes(value as LicenseStatus)) {
    throw validationError(`status must be one of: ${allowed.join(", ")}`);
  }
  return value as LicenseStatus;
}

function parseStatusQuery(value: unknown): LicenseStatus | undefined {
  const status = optionalQueryString(value, "status", 20);
  if (status === undefined) return undefined;
  if (!licenseStatuses.includes(status as LicenseStatus)) {
    throw validationError(`status must be one of: ${licenseStatuses.join(", ")}`);
  }
  return status as LicenseStatus;
}

function parseOptionalDate(value: unknown, field: string): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw validationError(`${field} must be a valid date`);
  }
  return new Date(value);
}

function parseReason(body: unknown): string | null {
  if (body === undefined || body === null) return null;
  const value = parseObject(body);
  return optionalNullableString(value.reason, "reason", 500) ?? null;
}
