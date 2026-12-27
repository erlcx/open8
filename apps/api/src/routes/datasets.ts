import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { hasCommunityPermission } from "@openten8/permissions";
import type { AuditActionType, AuditArea } from "@openten8/types";

import { getCommunityAccess } from "../lib/access";
import { datasetSlugTaken, ensureBuiltInDatasets } from "../lib/built-in-datasets";
import { requireRequestContext } from "../lib/context";
import { blocked, forbidden, notFound, validationError } from "../lib/errors";
import {
  createFieldDefinition,
  deleteFieldDefinition,
  ensureFieldDefinition,
  fieldScopeFilter,
  listFieldDefinitions,
  loadFieldDefinitions,
  parseCreateFieldBody,
  parseReorderBody,
  parseUpdateFieldBody,
  reorderFieldDefinitions,
  updateFieldDefinition,
  type FieldScope
} from "../lib/field-definitions";
import { normalizeFieldValues } from "../lib/record-schema";
import { uniqueSlug } from "../lib/slug";

interface DatasetParams {
  datasetRef: string;
}

interface DatasetFieldParams extends DatasetParams {
  fieldId: string;
}

interface DatasetEntryParams extends DatasetParams {
  entryId: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Dataset = typeof schema.datasets.$inferSelect;

export async function registerDatasetRoutes(app: FastifyInstance) {
  app.get(
    "/v1/datasets",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.records.datasets.read")) {
        throw forbidden();
      }

      // The penal code and 10-codes datasets always exist.
      await ensureBuiltInDatasets();

      const datasets = await db
        .select()
        .from(schema.datasets)
        .orderBy(asc(schema.datasets.name));

      const ids = datasets.map((dataset) => dataset.id);
      const entryCounts = new Map<string, number>();
      if (ids.length > 0) {
        const rows = await db
          .select({ datasetId: schema.datasetEntries.datasetId, total: count() })
          .from(schema.datasetEntries)
          .where(inArray(schema.datasetEntries.datasetId, ids))
          .groupBy(schema.datasetEntries.datasetId);
        for (const row of rows) entryCounts.set(row.datasetId, Number(row.total));
      }

      return {
        datasets: datasets.map((dataset) => ({
          ...dataset,
          entryCount: entryCounts.get(dataset.id) ?? 0
        }))
      };
    }
  );

  app.post(
    "/v1/datasets",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.records.datasets.manage")) {
        throw forbidden();
      }

      const input = parseCreateDatasetBody(request.body);

      const dataset = await db.transaction(async (tx) => {
        const slug = await uniqueSlug(input.name, (candidate) =>
          datasetSlugTaken(candidate)
        );

        const [created] = await tx
          .insert(schema.datasets)
          .values({
            kind: "custom",
            name: input.name,
            slug,
            description: input.description
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "dataset",
          action: "dataset.created",
          objectId: created.id,
          metadata: { dataset: created }
        });

        return created;
      });

      return { dataset };
    }
  );

  app.get(
    "/v1/datasets/:datasetRef",
    async (request: FastifyRequest<{ Params: DatasetParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.records.datasets.read")) {
        throw forbidden();
      }

      const dataset = await ensureDataset(request.params.datasetRef);
      const [fields, entries] = await Promise.all([
        listFieldDefinitions(db, datasetScope(dataset)),
        db
          .select()
          .from(schema.datasetEntries)
          .where(eq(schema.datasetEntries.datasetId, dataset.id))
          .orderBy(asc(schema.datasetEntries.createdAt))
      ]);

      return { dataset: { ...dataset, fields, entries } };
    }
  );

  app.patch(
    "/v1/datasets/:datasetRef",
    async (request: FastifyRequest<{ Params: DatasetParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.records.datasets.manage")) {
        throw forbidden();
      }

      const current = await ensureDataset(request.params.datasetRef);
      const input = parseUpdateDatasetBody(request.body);
      if (input.changedFields.length === 0) {
        throw validationError("At least one dataset field must be provided");
      }

      // The label field has to be one of this dataset's own fields — a stale key
      // (a renamed or deleted field) would silently fall back to "first filled"
      // and look like the setting had been ignored.
      if (input.values.labelFieldKey) {
        const definitions = await loadFieldDefinitions(db, datasetScope(current));
        if (!definitions.some((definition) => definition.key === input.values.labelFieldKey)) {
          throw validationError("labelFieldKey must be one of the dataset's fields");
        }
      }

      // Keep the URL slug in sync with the name.
      if (input.values.name && input.values.name !== current.name) {
        input.values.slug = await uniqueSlug(input.values.name, (candidate) =>
          datasetSlugTaken(candidate, current.id)
        );
      }

      const dataset = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.datasets)
          .set({ ...input.values, updatedAt: new Date() })
          .where(eq(schema.datasets.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "dataset",
          action: "dataset.updated",
          objectId: updated.id,
          metadata: { changedFields: input.changedFields, previous: current, next: updated }
        });

        return updated;
      });

      return { dataset };
    }
  );

  app.delete(
    "/v1/datasets/:datasetRef",
    async (request: FastifyRequest<{ Params: DatasetParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cms.records.datasets.manage")) {
        throw forbidden();
      }

      const current = await ensureDataset(request.params.datasetRef);
      if (current.kind !== "custom") {
        throw blocked("Built-in datasets can't be deleted");
      }

      await db.transaction(async (tx) => {
        // Entries cascade with the dataset. Its field definitions don't, because
        // `targetId` can point at several tables, so remove them here.
        await tx.delete(schema.recordFieldDefinitions).where(fieldScopeFilter(datasetScope(current)));
        await tx.delete(schema.datasets).where(eq(schema.datasets.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "dataset",
          action: "dataset.deleted",
          objectId: current.id,
          metadata: { dataset: current }
        });
      });

      return { ok: true };
    }
  );

  // --- dataset field schema (same engine as first-class record types) ------

  app.post(
    "/v1/datasets/:datasetRef/fields",
    async (request: FastifyRequest<{ Params: DatasetParams }>) => {
      const { context, dataset } = await requireDatasetManage(request);
      const input = parseCreateFieldBody(request.body);

      const field = await db.transaction(async (tx) => {
        const created = await createFieldDefinition(tx, datasetScope(dataset), input);
        await writeFieldAudit(tx, context.account.id, dataset.id, {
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
    "/v1/datasets/:datasetRef/fields/:fieldId",
    async (request: FastifyRequest<{ Params: DatasetFieldParams }>) => {
      const { context, dataset } = await requireDatasetManage(request);
      const current = await ensureFieldDefinition(db, datasetScope(dataset), request.params.fieldId);
      const input = parseUpdateFieldBody(request.body, current.type);
      if (input.changedFields.length === 0) {
        throw validationError("At least one field property must be provided");
      }

      const field = await db.transaction(async (tx) => {
        const updated = await updateFieldDefinition(tx, current, input.values);
        await writeFieldAudit(tx, context.account.id, dataset.id, {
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
    "/v1/datasets/:datasetRef/fields/:fieldId",
    async (request: FastifyRequest<{ Params: DatasetFieldParams }>) => {
      const { context, dataset } = await requireDatasetManage(request);
      const current = await ensureFieldDefinition(db, datasetScope(dataset), request.params.fieldId);
      if (current.system) {
        throw blocked("Built-in fields can't be deleted");
      }

      await db.transaction(async (tx) => {
        await deleteFieldDefinition(tx, current.id);
        // Don't leave the dataset pointing its dropdown label at a field that no
        // longer exists — that reads as "the setting stopped working".
        if (dataset.labelFieldKey === current.key) {
          await tx
            .update(schema.datasets)
            .set({ labelFieldKey: null, updatedAt: new Date() })
            .where(eq(schema.datasets.id, dataset.id));
        }
        await writeFieldAudit(tx, context.account.id, dataset.id, {
          action: "record_schema.field_deleted",
          fieldId: current.id,
          metadata: { field: current }
        });
      });

      return { ok: true };
    }
  );

  app.post(
    "/v1/datasets/:datasetRef/fields/reorder",
    async (request: FastifyRequest<{ Params: DatasetParams }>) => {
      const { context, dataset } = await requireDatasetManage(request);
      const orderedIds = parseReorderBody(request.body);

      const fields = await db.transaction(async (tx) => {
        const reordered = await reorderFieldDefinitions(tx, datasetScope(dataset), orderedIds);
        await writeFieldAudit(tx, context.account.id, dataset.id, {
          action: "record_schema.fields_reordered",
          fieldId: orderedIds[0] ?? null,
          metadata: { order: orderedIds }
        });
        return reordered;
      });

      return { fields };
    }
  );

  // --- dataset entries -----------------------------------------------------

  app.post(
    "/v1/datasets/:datasetRef/entries",
    async (request: FastifyRequest<{ Params: DatasetParams }>) => {
      const { context, dataset } = await requireDatasetManage(request);

      const entry = await db.transaction(async (tx) => {
        const definitions = await loadFieldDefinitions(tx, datasetScope(dataset));
        const values = normalizeFieldValues(definitions, parseEntryValues(request.body));

        const [created] = await tx
          .insert(schema.datasetEntries)
          .values({ datasetId: dataset.id, values })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "dataset",
          action: "dataset.entry_created",
          objectId: created.id,
          metadata: { datasetId: dataset.id, entry: created }
        });

        return created;
      });

      return { entry };
    }
  );

  app.patch(
    "/v1/datasets/:datasetRef/entries/:entryId",
    async (request: FastifyRequest<{ Params: DatasetEntryParams }>) => {
      const { context, dataset } = await requireDatasetManage(request);
      const current = await ensureEntry(dataset.id, request.params.entryId);

      const entry = await db.transaction(async (tx) => {
        const definitions = await loadFieldDefinitions(tx, datasetScope(dataset));
        const values = normalizeFieldValues(definitions, parseEntryValues(request.body));

        const [updated] = await tx
          .update(schema.datasetEntries)
          .set({ values, updatedAt: new Date() })
          .where(eq(schema.datasetEntries.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "dataset",
          action: "dataset.entry_updated",
          objectId: updated.id,
          metadata: { datasetId: dataset.id, previous: current, next: updated }
        });

        return updated;
      });

      return { entry };
    }
  );

  app.delete(
    "/v1/datasets/:datasetRef/entries/:entryId",
    async (request: FastifyRequest<{ Params: DatasetEntryParams }>) => {
      const { context, dataset } = await requireDatasetManage(request);
      const current = await ensureEntry(dataset.id, request.params.entryId);

      await db.transaction(async (tx) => {
        await tx.delete(schema.datasetEntries).where(eq(schema.datasetEntries.id, current.id));
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "dataset",
          action: "dataset.entry_deleted",
          objectId: current.id,
          metadata: { datasetId: dataset.id, entry: current }
        });
      });

      return { ok: true };
    }
  );
}

function datasetScope(dataset: Dataset): FieldScope {
  return { recordType: "dataset", targetId: dataset.id };
}

/** Shared guard for the dataset management routes. */
async function requireDatasetManage(request: FastifyRequest<{ Params: DatasetParams }>) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);

  if (!hasCommunityPermission(access.subject, "cms.records.datasets.manage")) {
    throw forbidden();
  }

  const dataset = await ensureDataset(request.params.datasetRef);
  return { context, access, dataset };
}

async function ensureDataset(ref: string) {
  const dataset = await db.query.datasets.findFirst({
    where: UUID_PATTERN.test(ref) ? eq(schema.datasets.id, ref) : eq(schema.datasets.slug, ref)
  });

  if (!dataset) {
    throw notFound("Dataset was not found");
  }

  return dataset;
}

async function ensureEntry(datasetId: string, entryId: string) {
  if (!UUID_PATTERN.test(entryId)) {
    throw notFound("Entry was not found");
  }

  const entry = await db.query.datasetEntries.findFirst({
    where: and(eq(schema.datasetEntries.id, entryId), eq(schema.datasetEntries.datasetId, datasetId))
  });

  if (!entry) {
    throw notFound("Entry was not found");
  }

  return entry;
}

function parseCreateDatasetBody(body: unknown) {
  const value = parseObject(body);
  // Only custom datasets are created here; the built-in kinds are auto-provisioned.
  if (value.kind !== undefined && value.kind !== "custom") {
    throw validationError("Penal code and 10-codes already exist");
  }
  return {
    name: requiredString(value.name, "name", 2, 120),
    description: optionalNullableString(value.description, "description", 1000)
  };
}

function parseUpdateDatasetBody(body: unknown) {
  const value = parseObject(body);
  const values: Partial<typeof schema.datasets.$inferInsert> = {};
  const changedFields: string[] = [];

  if (value.kind !== undefined) {
    // A dataset's kind is fixed once created (the CAD references it by kind).
    throw validationError("A dataset's kind cannot be changed");
  }
  if (value.name !== undefined) {
    values.name = requiredString(value.name, "name", 2, 120);
    changedFields.push("name");
  }
  if (value.description !== undefined) {
    values.description = optionalNullableString(value.description, "description", 1000);
    changedFields.push("description");
  }
  if (value.labelFieldKey !== undefined) {
    values.labelFieldKey = optionalNullableString(value.labelFieldKey, "labelFieldKey", 64);
    changedFields.push("labelFieldKey");
  }

  return { values, changedFields };
}

function parseEntryValues(body: unknown) {
  const value = parseObject(body);
  // Entry payloads carry their values under `values`.
  if (value.values === undefined) {
    return {};
  }
  if (!value.values || typeof value.values !== "object" || Array.isArray(value.values)) {
    throw validationError("values must be an object");
  }
  return value.values as Record<string, unknown>;
}


async function writeFieldAudit(
  tx: Pick<typeof db, "insert">,
  actorAccountId: string,
  datasetId: string,
  input: { action: AuditActionType; fieldId: string | null; metadata: Record<string, unknown> }
) {
  await writeAudit(tx, {
    actorAccountId,
    area: "record_schema",
    action: input.action,
    objectType: "record_field_definition",
    objectId: input.fieldId,
    metadata: { recordType: "dataset", datasetId, ...input.metadata }
  });
}

async function writeAudit(
  tx: Pick<typeof db, "insert">,
  input: {
    actorAccountId: string;
    area: AuditArea;
    action: AuditActionType;
    objectType?: string;
    objectId: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  await tx.insert(schema.auditLogs).values({
    actorAccountId: input.actorAccountId,
    area: input.area,
    action: input.action,
    objectType: input.objectType ?? "dataset",
    objectId: input.objectId,
    metadata: input.metadata ?? {}
  });
}


function parseObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

function requiredString(value: unknown, field: string, minLength: number, maxLength: number) {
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

function optionalNullableString(value: unknown, field: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw validationError(`${field} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > maxLength) {
    throw validationError(`${field} must be at most ${maxLength} characters`);
  }
  return trimmed;
}
