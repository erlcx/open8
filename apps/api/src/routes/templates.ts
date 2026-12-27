import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq, max } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import type { FieldType } from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { ensureBuiltInDatasets, getDatasetByKind } from "../lib/built-in-datasets";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound } from "../lib/errors";
import { fieldScopeFilter, loadFieldDefinitions, type FieldScope } from "../lib/field-definitions";
import { normalizeFieldConfig, normalizeFieldValues } from "../lib/record-schema";
import { uniqueSlug } from "../lib/slug";
import {
  findTemplate,
  TEMPLATES,
  type DatasetTemplate,
  type LicenseTypeTemplate,
  type RecordFieldsTemplate,
  type Template,
  type TemplateField
} from "../lib/templates";

interface TemplateParams {
  templateKey: string;
}

/** Transaction-or-db handle the seeding helpers read and write through. */
type Exec = Pick<typeof db, "select" | "insert">;

export async function registerTemplateRoutes(app: FastifyInstance) {
  // The catalog is static, curated content — list it to anyone who can read
  // either the record schemas or the datasets (the surfaces it seeds).
  app.get(
    "/v1/templates",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const canBrowse =
        hasCommunityPermission(access.subject, "cms.records.schema.read") ||
        hasCommunityPermission(access.subject, "cms.records.schema.manage") ||
        hasCommunityPermission(access.subject, "cms.records.datasets.read") ||
        hasCommunityPermission(access.subject, "cms.records.datasets.manage");
      if (!canBrowse) {
        throw forbidden();
      }

      return { templates: TEMPLATES };
    }
  );

  app.post(
    "/v1/templates/:templateKey/apply",
    async (request: FastifyRequest<{ Params: TemplateParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const template = findTemplate(request.params.templateKey);
      if (!template) {
        throw notFound("Template was not found");
      }

      if (template.category === "dataset") {
        requireDatasetsManage(access);
      } else {
        requireSchemaManage(access);
      }

      return { result: await applyTemplate(context.account.id, template) };
    }
  );
}

/**
 * Apply one starter template to a community (additive, idempotent). Extracted so
 * community creation can reuse the exact seeding logic —
 * field schemas, lookups/auto-fill, license types, and datasets — for the templates
 * a community template references. Callers gate on the right permission first (the
 * owner holds everything at creation time).
 */
export async function applyTemplate(actorId: string, template: Template) {
  switch (template.category) {
    case "record_fields":
      return applyRecordFieldsTemplate(actorId, template);
    case "license_type":
      return applyLicenseTypeTemplate(actorId, template);
    case "dataset":
      return applyDatasetTemplate(actorId, template);
  }
}

function requireSchemaManage(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.records.schema.manage")) {
    throw forbidden();
  }
}

function requireDatasetsManage(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.records.datasets.manage")) {
    throw forbidden();
  }
}

// --- apply by category ------------------------------------------------------

async function applyRecordFieldsTemplate(accountId: string, template: RecordFieldsTemplate) {
  const scope: FieldScope = {
    recordType: template.recordType,
    targetId: null
  };

  // Lookup fields bind to a built-in dataset by kind; make sure it (and its
  // system fields) exist before we resolve the binding.
  if (template.fields.some((field) => field.type === "lookup")) {
    await ensureBuiltInDatasets();
  }

  return db.transaction(async (tx) => {
    const { seeded, skipped } = await seedFields(tx, scope, template.fields);

    await writeAudit(tx, {
      actorAccountId: accountId,
      area: "record_schema",
      action: "template.applied",
      objectType: "record_field_definition",
      objectId: null,
      metadata: { template: templateMeta(template), recordType: template.recordType, seeded, skipped }
    });

    return { category: "record_fields" as const, recordType: template.recordType, seeded, skipped };
  });
}

async function applyLicenseTypeTemplate(accountId: string, template: LicenseTypeTemplate) {
  if (template.fields.some((field) => field.type === "lookup")) {
    await ensureBuiltInDatasets();
  }

  return db.transaction(async (tx) => {
    const slug = await uniqueSlug(template.name, (candidate) =>
      licenseTypeSlugTaken(tx, candidate)
    );

    const [licenseType] = await tx
      .insert(schema.licenseTypes)
      .values({
        name: template.name,
        slug,
        description: template.licenseDescription
      })
      .returning();

    const scope: FieldScope = {
      recordType: "license_type",
      targetId: licenseType.id
    };
    const { seeded, skipped } = await seedFields(tx, scope, template.fields);

    await writeAudit(tx, {
      actorAccountId: accountId,
      area: "record",
      action: "template.applied",
      objectType: "license_type",
      objectId: licenseType.id,
      metadata: { template: templateMeta(template), licenseType, seeded, skipped }
    });

    return {
      category: "license_type" as const,
      licenseType: { id: licenseType.id, slug: licenseType.slug, name: licenseType.name },
      seeded,
      skipped
    };
  });
}

async function applyDatasetTemplate(accountId: string, template: DatasetTemplate) {
  await ensureBuiltInDatasets();
  const dataset = await getDatasetByKind(template.datasetKind);
  if (!dataset) {
    throw notFound("Dataset was not found");
  }

  return db.transaction(async (tx) => {
    const definitions = await loadFieldDefinitions(tx, {
      recordType: "dataset",
      targetId: dataset.id
    });

    // Skip entries whose dedupe key (e.g. the penal code / 10-code) already
    // exists so applying is idempotent and never duplicates an existing row.
    const existing = await tx
      .select({ values: schema.datasetEntries.values })
      .from(schema.datasetEntries)
      .where(eq(schema.datasetEntries.datasetId, dataset.id));
    const have = new Set(
      existing
        .map((row) => dedupeValue(row.values[template.dedupeKey]))
        .filter((value): value is string => value !== undefined)
    );

    let seeded = 0;
    let skipped = 0;
    for (const entry of template.entries) {
      const dedupe = dedupeValue(entry[template.dedupeKey]);
      if (dedupe !== undefined && have.has(dedupe)) {
        skipped++;
        continue;
      }
      const values = normalizeFieldValues(definitions, entry);
      await tx.insert(schema.datasetEntries).values({ datasetId: dataset.id, values });
      if (dedupe !== undefined) have.add(dedupe);
      seeded++;
    }

    await writeAudit(tx, {
      actorAccountId: accountId,
      area: "dataset",
      action: "template.applied",
      objectType: "dataset",
      objectId: dataset.id,
      metadata: { template: templateMeta(template), datasetId: dataset.id, seeded, skipped }
    });

    return {
      category: "dataset" as const,
      dataset: { id: dataset.id, slug: dataset.slug, name: dataset.name, kind: dataset.kind },
      seeded,
      skipped
    };
  });
}

// --- field seeding ----------------------------------------------------------

/**
 * Append a template's fields to a scope, skipping any key already present so the
 * owner's edits are never overwritten. Non-lookup fields are inserted first so
 * lookup auto-fill targets exist; each auto-fill rule is dropped unless its source
 * (a bound-dataset field) and target (a field in this scope) exist and have
 * compatible types — leaving editable starting values, never broken bindings.
 */
async function seedFields(exec: Exec, scope: FieldScope, fields: TemplateField[]) {
  const existing = await exec
    .select({ key: schema.recordFieldDefinitions.key })
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope));
  const have = new Set(existing.map((row) => row.key));

  const toInsert = fields.filter((field) => !have.has(field.key));
  const skipped = fields.length - toInsert.length;
  if (toInsert.length === 0) {
    return { seeded: 0, skipped };
  }

  const [{ value: highest } = { value: null }] = await exec
    .select({ value: max(schema.recordFieldDefinitions.position) })
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope));
  let position = (highest ?? -1) + 1;

  const nonLookups = toInsert.filter((field) => field.type !== "lookup");
  const lookups = toInsert.filter((field) => field.type === "lookup");

  for (const field of nonLookups) {
    await exec.insert(schema.recordFieldDefinitions).values({
      recordType: scope.recordType,
      targetId: scope.targetId,
      key: field.key,
      label: field.label,
      type: field.type,
      required: field.required ?? false,
      helpText: field.helpText ?? null,
      config: normalizeFieldConfig(field.type, field.config ?? {}),
      position: position++
    });
  }

  if (lookups.length > 0) {
    const current = await loadFieldDefinitions(exec, scope);
    const targetTypes = new Map(current.map((definition) => [definition.key, definition.type]));

    for (const field of lookups) {
      const binding = field.lookup;
      const dataset = binding ? await getDatasetByKind(binding.datasetKind) : undefined;
      if (!binding || !dataset) {
        continue;
      }

      const sourceDefs = await loadFieldDefinitions(exec, {
        recordType: "dataset",
        targetId: dataset.id
      });
      const sourceTypes = new Map(sourceDefs.map((definition) => [definition.key, definition.type]));

      const rules = (binding.autoFill ?? []).filter((rule) => {
        const source = sourceTypes.get(rule.from);
        const target = targetTypes.get(rule.to);
        return source !== undefined && target !== undefined && autoFillCompatible(source, target);
      });

      await exec.insert(schema.recordFieldDefinitions).values({
        recordType: scope.recordType,
        targetId: scope.targetId,
        key: field.key,
        label: field.label,
        type: "lookup",
        required: field.required ?? false,
        helpText: field.helpText ?? null,
        config: normalizeFieldConfig("lookup", { datasetId: dataset.id, autoFill: rules }),
        position: position++
      });
      // A later lookup in the same template may map onto this one.
      targetTypes.set(field.key, "lookup");
    }
  }

  return { seeded: toInsert.length, skipped };
}

const NUMERIC_FIELD_TYPES = new Set<FieldType>(["number", "money"]);

/** Mirror of the route-layer rule: a source value may seed a same-type or numeric target. */
function autoFillCompatible(source: FieldType, target: FieldType) {
  if (source === target) return true;
  return NUMERIC_FIELD_TYPES.has(source) && NUMERIC_FIELD_TYPES.has(target);
}

// --- helpers ----------------------------------------------------------------

async function licenseTypeSlugTaken(tx: DbExecutor, slug: string) {
  const existing = await tx.query.licenseTypes.findFirst({
    where: eq(schema.licenseTypes.slug, slug)
  });
  return Boolean(existing);
}

/** Normalize a dedupe key value for comparison (codes are case/space-insensitive). */
function dedupeValue(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    return trimmed === "" ? undefined : trimmed;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function templateMeta(template: Template) {
  return { key: template.key, version: template.version, name: template.name, category: template.category };
}
