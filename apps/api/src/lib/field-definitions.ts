import { and, asc, eq, isNull, max } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import type { RecordType } from "@openten8/types";

import type { FieldType } from "@openten8/types";

import { notFound, validationError } from "./errors";
import {
  isFieldType,
  normalizeFieldConfig,
  toFieldKey,
  type AutoFillRule,
  type FieldDefinition
} from "./record-schema";

/**
 * Shared CRUD for the custom-field schema engine. A {@link FieldScope} pins the
 * definitions to a record type and, for owner-defined types, a specific target
 * (a dataset or license type). The first-class record-type routes and the
 * dataset routes both drive their field schemas through these helpers.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELD_KEY_MAX = 64;

export interface FieldScope {
  recordType: RecordType;
  /** Null for first-class singletons; the dataset / license type id otherwise. */
  targetId: string | null;
}

type Reader = Pick<typeof db, "select">;
type Writer = Pick<typeof db, "select" | "insert" | "update" | "delete">;

type FieldRow = typeof schema.recordFieldDefinitions.$inferSelect;

export function fieldScopeFilter(scope: FieldScope) {
  return and(
    eq(schema.recordFieldDefinitions.recordType, scope.recordType),
    scope.targetId === null
      ? isNull(schema.recordFieldDefinitions.targetId)
      : eq(schema.recordFieldDefinitions.targetId, scope.targetId)
  );
}

export async function listFieldDefinitions(exec: Reader, scope: FieldScope) {
  return exec
    .select()
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope))
    .orderBy(asc(schema.recordFieldDefinitions.position), asc(schema.recordFieldDefinitions.label));
}

/** Field definitions in the shape the value engine needs. */
export async function loadFieldDefinitions(
  exec: Reader,
  scope: FieldScope
): Promise<FieldDefinition[]> {
  const rows = await listFieldDefinitions(exec, scope);
  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    type: row.type,
    required: row.required,
    config: row.config
  }));
}

export async function ensureFieldDefinition(exec: Reader, scope: FieldScope, fieldId: string) {
  if (!UUID_PATTERN.test(fieldId)) {
    throw notFound("Field was not found");
  }

  const [field] = await exec
    .select()
    .from(schema.recordFieldDefinitions)
    .where(and(fieldScopeFilter(scope), eq(schema.recordFieldDefinitions.id, fieldId)))
    .limit(1);

  if (!field) {
    throw notFound("Field was not found");
  }

  return field;
}

export interface CreateFieldInput {
  label: string;
  type: FieldRow["type"];
  required: boolean;
  helpText: string | null;
  config: Record<string, unknown>;
}

export async function createFieldDefinition(exec: Writer, scope: FieldScope, input: CreateFieldInput) {
  if (input.type === "lookup") {
    await validateLookupConfig(exec, scope, input.config);
  }

  const key = await uniqueFieldKey(exec, scope, toFieldKey(input.label));
  const [{ value: highest } = { value: null }] = await exec
    .select({ value: max(schema.recordFieldDefinitions.position) })
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope));

  const [created] = await exec
    .insert(schema.recordFieldDefinitions)
    .values({
      recordType: scope.recordType,
      targetId: scope.targetId,
      key,
      label: input.label,
      type: input.type,
      required: input.required,
      helpText: input.helpText,
      config: input.config,
      position: (highest ?? -1) + 1
    })
    .returning();

  return created;
}

export async function updateFieldDefinition(
  exec: Writer,
  field: FieldRow,
  values: Partial<typeof schema.recordFieldDefinitions.$inferInsert>
) {
  // The type is immutable, so a lookup field stays a lookup; revalidate its
  // binding + mapping whenever the config changes, excluding itself as a target.
  if (field.type === "lookup" && values.config !== undefined) {
    await validateLookupConfig(
      exec,
      { recordType: field.recordType, targetId: field.targetId },
      values.config,
      field.key
    );
  }

  const [updated] = await exec
    .update(schema.recordFieldDefinitions)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(schema.recordFieldDefinitions.id, field.id))
    .returning();

  return updated;
}

export async function deleteFieldDefinition(exec: Writer, fieldId: string) {
  await exec.delete(schema.recordFieldDefinitions).where(eq(schema.recordFieldDefinitions.id, fieldId));
}

export async function reorderFieldDefinitions(exec: Writer, scope: FieldScope, orderedIds: string[]) {
  const existing = await exec
    .select({ id: schema.recordFieldDefinitions.id })
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope));

  const existingIds = new Set(existing.map((row) => row.id));
  if (orderedIds.length !== existingIds.size || orderedIds.some((id) => !existingIds.has(id))) {
    throw validationError("The reorder list must contain exactly the existing field ids");
  }

  await Promise.all(
    orderedIds.map((id, index) =>
      exec
        .update(schema.recordFieldDefinitions)
        .set({ position: index, updatedAt: new Date() })
        .where(eq(schema.recordFieldDefinitions.id, id))
    )
  );

  return listFieldDefinitions(exec, scope);
}

/** Ensure a derived key is unique within the scope, suffixing if needed. */
async function uniqueFieldKey(exec: Reader, scope: FieldScope, base: string) {
  const rows = await exec
    .select({ key: schema.recordFieldDefinitions.key })
    .from(schema.recordFieldDefinitions)
    .where(fieldScopeFilter(scope));

  const taken = new Set(rows.map((row) => row.key));
  if (!taken.has(base)) {
    return base;
  }

  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}_${suffix}`.slice(0, FIELD_KEY_MAX);
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}

// --- lookup binding + auto-fill validation ---------------------------------

/**
 * Validate a lookup field's dataset binding and auto-fill mapping against the
 * real schemas: the dataset must belong to the community, every auto-fill source
 * must be a field on that dataset, and every target must be a field on the
 * owning record type (other than the lookup itself) of a compatible type.
 */
async function validateLookupConfig(
  exec: Reader,
  scope: FieldScope,
  config: Record<string, unknown>,
  selfKey?: string
) {
  const datasetId = config.datasetId as string;

  const [dataset] = await exec
    .select({ id: schema.datasets.id })
    .from(schema.datasets)
    .where(eq(schema.datasets.id, datasetId))
    .limit(1);

  if (!dataset) {
    throw validationError("The lookup field's dataset was not found in this community");
  }

  const rules = (config.autoFill as AutoFillRule[] | undefined) ?? [];
  if (rules.length === 0) {
    return;
  }

  const [datasetFields, ownFields] = await Promise.all([
    loadFieldDefinitions(exec, { recordType: "dataset", targetId: datasetId }),
    loadFieldDefinitions(exec, scope)
  ]);

  const sourceTypes = new Map(datasetFields.map((field) => [field.key, field.type]));
  const targetTypes = new Map(
    ownFields.filter((field) => field.key !== selfKey).map((field) => [field.key, field.type])
  );

  for (const rule of rules) {
    const sourceType = sourceTypes.get(rule.from);
    if (!sourceType) {
      throw validationError(`Auto-fill source "${rule.from}" is not a field on the bound dataset`);
    }
    const targetType = targetTypes.get(rule.to);
    if (!targetType) {
      throw validationError(`Auto-fill target "${rule.to}" is not a field on this record type`);
    }
    if (!typesCompatible(sourceType, targetType)) {
      throw validationError(
        `Auto-fill "${rule.from}" → "${rule.to}" maps incompatible field types (${sourceType} → ${targetType})`
      );
    }
  }
}

const NUMERIC_FIELD_TYPES = new Set<FieldType>(["number", "money"]);

/** Whether an auto-fill source value can seed a target field. */
function typesCompatible(source: FieldType, target: FieldType) {
  if (source === target) return true;
  return NUMERIC_FIELD_TYPES.has(source) && NUMERIC_FIELD_TYPES.has(target);
}

// --- request body parsing --------------------------------------------------

export function parseCreateFieldBody(body: unknown): CreateFieldInput {
  const value = parseObject(body);
  if (!isFieldType(value.type)) {
    throw validationError("type must be one of the supported field types");
  }

  return {
    label: requiredString(value.label, "label", 1, 80),
    type: value.type,
    required: parseBoolean(value.required, "required") ?? false,
    helpText: optionalNullableString(value.helpText, "helpText", 500),
    config: normalizeFieldConfig(value.type, value.config)
  };
}

export function parseUpdateFieldBody(body: unknown, type: FieldRow["type"]) {
  const value = parseObject(body);
  const values: Partial<typeof schema.recordFieldDefinitions.$inferInsert> = {};
  const changedFields: string[] = [];

  if (value.label !== undefined) {
    values.label = requiredString(value.label, "label", 1, 80);
    changedFields.push("label");
  }
  if (value.required !== undefined) {
    values.required = parseBoolean(value.required, "required") ?? false;
    changedFields.push("required");
  }
  if (value.helpText !== undefined) {
    values.helpText = optionalNullableString(value.helpText, "helpText", 500);
    changedFields.push("helpText");
  }
  if (value.config !== undefined) {
    // The stable key and type are immutable; config is revalidated against the
    // existing field type.
    values.config = normalizeFieldConfig(type, value.config);
    changedFields.push("config");
  }

  return { values, changedFields };
}

export function parseReorderBody(body: unknown): string[] {
  const value = parseObject(body);
  const order = value.order;
  if (!Array.isArray(order) || order.some((id) => typeof id !== "string" || !UUID_PATTERN.test(id))) {
    throw validationError("order must be an array of field ids");
  }
  if (new Set(order as string[]).size !== order.length) {
    throw validationError("order must not contain duplicate ids");
  }
  return order as string[];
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

function parseBoolean(value: unknown, field: string) {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw validationError(`${field} must be a boolean`);
  }
  return value;
}
