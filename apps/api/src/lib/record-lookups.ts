import { and, eq } from "drizzle-orm";
import { db, schema } from "@openten8/db";

import { validationError } from "./errors";
import { isUuid } from "./parse";
import { resolveAutoFill, type FieldDefinition } from "./record-schema";

/**
 * Shared lookup-field resolution for record-instance writes. A `lookup` field
 * references an entry in a bound dataset; on creation the configured auto-fill
 * mapping seeds **editable** starting values (never locks). Both the CMS record
 * route (`records.ts`) and the CAD LEO-record route (`cad-records.ts`) drive
 * citation/warrant/arrest writes through this, so the rule lives in one place.
 */

type Reader = Pick<typeof db, "select">;

/**
 * Validate every provided lookup value against its bound dataset and, when
 * requested, collect the auto-fill defaults from the chosen entries. Returns a
 * map of target field key → starting value (empty when not applying auto-fill).
 */
export async function resolveLookups(
  exec: Reader,
  definitions: readonly FieldDefinition[],
  rawValues: Record<string, unknown>,
  applyAutoFill: boolean
): Promise<Record<string, unknown>> {
  const defaults: Record<string, unknown> = {};

  for (const definition of definitions) {
    if (definition.type !== "lookup") continue;
    const raw = rawValues[definition.key];
    if (raw === undefined || raw === null || raw === "") continue;
    if (typeof raw !== "string") {
      throw validationError(`${definition.label} must reference a dataset entry`);
    }

    const datasetId = definition.config.datasetId as string | undefined;
    if (!datasetId) continue;

    const entry = await loadDatasetEntry(exec, datasetId, raw);
    if (!entry) {
      throw validationError(`${definition.label} references an entry that isn't in the bound dataset`);
    }

    if (applyAutoFill) {
      Object.assign(defaults, resolveAutoFill(definition.config, entry.values));
    }
  }

  return defaults;
}

export async function loadDatasetEntry(exec: Reader, datasetId: string, entryId: string) {
  if (!isUuid(entryId)) return null;

  const row = await exec
    .select({ values: schema.datasetEntries.values })
    .from(schema.datasetEntries)
    .innerJoin(schema.datasets, eq(schema.datasetEntries.datasetId, schema.datasets.id))
    .where(
      and(eq(schema.datasetEntries.id, entryId), eq(schema.datasetEntries.datasetId, datasetId))
    )
    .limit(1);

  return row[0] ?? null;
}
