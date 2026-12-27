import { and, eq, inArray, max, ne } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import type { BuiltInDatasetKind, DatasetKind, FieldType } from "@open8/types";

import { fieldScopeFilter, type FieldScope } from "./field-definitions";
import { uniqueSlug } from "./slug";

/**
 * The two built-in reference datasets. Their default fields
 * are seeded as non-removable `system` fields; the owner populates the contents
 * (or seeds them from a template). Shared by the dataset routes (which provision
 * them on read) and the template engine (which seeds entries into them and binds
 * record-type lookups to them by kind).
 */

export interface DefaultField {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  config: Record<string, unknown>;
}

export const BUILT_IN_DATASETS: { kind: BuiltInDatasetKind; name: string; fields: DefaultField[] }[] = [
  {
    kind: "penal_code",
    name: "Penal Code",
    fields: [
      { key: "code", label: "Code", type: "text", required: true, config: {} },
      { key: "title", label: "Title", type: "text", required: true, config: {} },
      { key: "description", label: "Description", type: "text", required: false, config: { multiline: true } },
      { key: "fine", label: "Fine", type: "money", required: false, config: { currency: "USD" } }
    ]
  },
  {
    kind: "ten_codes",
    name: "10-Codes",
    fields: [
      { key: "code", label: "Code", type: "text", required: true, config: {} },
      { key: "meaning", label: "Meaning", type: "text", required: true, config: {} }
    ]
  }
];

export async function datasetSlugTaken(tx: DbExecutor, slug: string, excludeId?: string) {
  const existing = await tx.query.datasets.findFirst({
    where: and(
      eq(schema.datasets.slug, slug),
      excludeId ? ne(schema.datasets.id, excludeId) : undefined
    )
  });
  return Boolean(existing);
}

/** Fetch the dataset of a built-in kind (there is at most one of each). */
export async function getDatasetByKind(tx: DbExecutor, kind: DatasetKind) {
  return tx.query.datasets.findFirst({
    where: eq(schema.datasets.kind, kind)
  });
}

/**
 * Guarantee the penal code and 10-codes datasets exist for a community. Idempotent
 * and race-safe (the partial unique index on built-in kinds backstops a parallel
 * insert). Owners populate and may rename them, but their kind is fixed.
 */
export async function ensureBuiltInDatasets() {
  const existing = await db
    .select({ id: schema.datasets.id, kind: schema.datasets.kind })
    .from(schema.datasets)
    .where(inArray(schema.datasets.kind, BUILT_IN_DATASETS.map((entry) => entry.kind)));

  const byKind = new Map(existing.map((row) => [row.kind, row.id]));
  for (const builtIn of BUILT_IN_DATASETS) {
    let datasetId = byKind.get(builtIn.kind);
    if (!datasetId) {
      const slug = await uniqueSlug(builtIn.name, (candidate) => datasetSlugTaken(db, candidate));
      const [created] = await db
        .insert(schema.datasets)
        .values({ kind: builtIn.kind, name: builtIn.name, slug })
        .onConflictDoNothing()
        .returning();
      // Lost the create race — fetch the row another request just inserted.
      datasetId =
        created?.id ??
        (
          await db.query.datasets.findFirst({
            where: eq(schema.datasets.kind, builtIn.kind)
          })
        )?.id;
    }

    if (datasetId) {
      await ensureDefaultDatasetFields(datasetId, builtIn.fields);
    }
  }
}

/** Seed any missing default (system) fields onto a built-in dataset, by key. */
async function ensureDefaultDatasetFields(datasetId: string, fields: DefaultField[]) {
  const scope: FieldScope = { recordType: "dataset", targetId: datasetId };
  const existing = await db
    .select({ key: schema.recordFieldDefinitions.key })
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope));

  const have = new Set(existing.map((row) => row.key));
  const missing = fields.filter((field) => !have.has(field.key));
  if (missing.length === 0) return;

  const [{ value: highest } = { value: null }] = await db
    .select({ value: max(schema.recordFieldDefinitions.position) })
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope));

  let position = (highest ?? -1) + 1;
  await db
    .insert(schema.recordFieldDefinitions)
    .values(
      missing.map((field) => ({
        recordType: "dataset" as const,
        targetId: datasetId,
        key: field.key,
        label: field.label,
        type: field.type,
        required: field.required,
        config: field.config,
        position: position++,
        system: true
      }))
    )
    .onConflictDoNothing();
}
