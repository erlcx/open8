import {
  fieldTypes,
  firstClassRecordTypes,
  isTextFormat,
  matchesTextFormat,
  TEXT_VALUE_LIMIT,
  textFormats,
  type FieldType,
  type FirstClassRecordType,
  type TextFormat
} from "@open8/types";

import { validationError } from "./errors";
import { uploadedImage } from "./uploaded-image";

/**
 * The custom-field schema engine. Validates per-type field config and normalizes
 * record-instance values against a set of field definitions. Record-type routes
 * own the definition CRUD; the record-instance routes (characters, vehicles,
 * citations, …) call {@link normalizeFieldValues} to store values flexibly,
 * keyed by each definition's stable key — no per-field columns, no migrations.
 */

/** A field definition as the engine needs to reason about it. */
export interface FieldDefinition {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  config: Record<string, unknown>;
}

export function isFirstClassRecordType(value: string): value is FirstClassRecordType {
  return (firstClassRecordTypes as readonly string[]).includes(value);
}

export function isFieldType(value: unknown): value is FieldType {
  return typeof value === "string" && (fieldTypes as readonly string[]).includes(value);
}

const FIELD_KEY_MAX = 64;

/** Derive a stable snake_case key from a label. Caller ensures uniqueness. */
export function toFieldKey(label: string) {
  const key = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, FIELD_KEY_MAX);

  if (!key) {
    throw validationError("label must contain at least one letter or number");
  }

  return key;
}

interface SelectOption {
  value: string;
  label: string;
}

/**
 * Validate and normalize a field's type-specific config. Returns the config that
 * should be persisted; throws a validation error on malformed input.
 */
export function normalizeFieldConfig(type: FieldType, raw: unknown): Record<string, unknown> {
  const config = asObject(raw, "config");

  switch (type) {
    case "text":
      return pruneUndefined({
        multiline: optionalBoolean(config.multiline, "config.multiline"),
        maxLength: optionalPositiveInt(config.maxLength, "config.maxLength"),
        format: optionalTextFormat(config.format)
      });
    case "number":
      return pruneUndefined({
        min: optionalNumber(config.min, "config.min"),
        max: optionalNumber(config.max, "config.max"),
        integer: optionalBoolean(config.integer, "config.integer")
      });
    case "money":
      return { currency: parseCurrency(config.currency) };
    case "date":
      return pruneUndefined({ includeTime: optionalBoolean(config.includeTime, "config.includeTime") });
    case "boolean":
    case "image":
      return {};
    case "select":
      return {
        options: parseSelectOptions(config.options),
        multiple: optionalBoolean(config.multiple, "config.multiple") ?? false
      };
    case "lookup":
      // A lookup field references an entry in a bound dataset. The auto-fill
      // mapping (which dataset-entry fields seed which record fields) is
      // structural here; cross-schema validity is checked at the route layer
      // (it needs the dataset and owning schemas). See {@link parseAutoFill}.
      return {
        datasetId: requireUuid(config.datasetId, "config.datasetId"),
        autoFill: parseAutoFill(config.autoFill)
      };
    default: {
      const exhaustive: never = type;
      throw validationError(`Unsupported field type: ${String(exhaustive)}`);
    }
  }
}

/**
 * Normalize a record instance's values against its field definitions. Returns a
 * map keyed by field key holding coerced values. Enforces required fields,
 * rejects unknown keys, and validates each value against its field type.
 */
export function normalizeFieldValues(
  definitions: readonly FieldDefinition[],
  rawValues: unknown
): Record<string, unknown> {
  const values = asObject(rawValues, "values");
  const known = new Set(definitions.map((definition) => definition.key));

  for (const key of Object.keys(values)) {
    if (!known.has(key)) {
      throw validationError(`Unknown field "${key}"`);
    }
  }

  const result: Record<string, unknown> = {};

  for (const definition of definitions) {
    const provided = values[definition.key];

    if (provided === undefined || provided === null || provided === "") {
      if (definition.required) {
        throw validationError(`${definition.label} is required`);
      }
      continue;
    }

    result[definition.key] = coerceValue(definition, provided);
  }

  return result;
}

function coerceValue(definition: FieldDefinition, value: unknown): unknown {
  const field = `${definition.key}`;

  switch (definition.type) {
    case "text":
      return requireBoundedString(definition, requireString(value, field));
    case "image":
      return uploadedImage(requireString(value, field), definition.label);
    case "lookup":
      return requireString(value, field);
    case "number":
    case "money":
      return requireBoundedNumber(definition, requireFiniteNumber(value, field));
    case "boolean":
      if (typeof value !== "boolean") {
        throw validationError(`${definition.label} must be true or false`);
      }
      return value;
    case "date":
      return requireDate(value, definition.label);
    case "select":
      return coerceSelect(definition, value);
    default: {
      const exhaustive: never = definition.type;
      throw validationError(`Unsupported field type: ${String(exhaustive)}`);
    }
  }
}

function coerceSelect(definition: FieldDefinition, value: unknown) {
  const options = (definition.config.options as SelectOption[] | undefined) ?? [];
  const allowed = new Set(options.map((option) => option.value));
  const multiple = definition.config.multiple === true;

  const check = (candidate: unknown) => {
    const str = requireString(candidate, definition.key);
    if (!allowed.has(str)) {
      throw validationError(`${definition.label} has an invalid option`);
    }
    return str;
  };

  if (multiple) {
    if (!Array.isArray(value)) {
      throw validationError(`${definition.label} must be a list of options`);
    }
    return value.map(check);
  }

  return check(value);
}

// --- primitive parsers -----------------------------------------------------

function asObject(value: unknown, field: string): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw validationError(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

/**
 * Enforce a text field's own `config.maxLength` (bounded by {@link TEXT_VALUE_LIMIT})
 * and its `config.format`, if the schema sets one.
 */
function requireBoundedString(definition: FieldDefinition, value: string): string {
  const ceiling = definition.config.multiline === true
    ? TEXT_VALUE_LIMIT.multiline
    : TEXT_VALUE_LIMIT.single;
  const configured = definition.config.maxLength;
  const limit = typeof configured === "number" ? Math.min(configured, ceiling) : ceiling;
  if (value.length > limit) {
    throw validationError(`${definition.label} must be at most ${limit} characters`);
  }

  const format = definition.config.format;
  if (isTextFormat(format) && !matchesTextFormat(format, value)) {
    throw validationError(`${definition.label}: ${textFormats[format].hint}`);
  }
  return value;
}

function requireString(value: unknown, field: string) {
  if (typeof value !== "string" || value.trim() === "") {
    throw validationError(`${field} must be a non-empty string`);
  }
  return value.trim();
}

/**
 * Apply a number field's own `min`/`max`/`integer` config. {@link normalizeFieldConfig}
 * has persisted these since the field type existed and the stock templates rely on them
 * (weight is `min: 0`, vehicle year is `1900..2100`), but nothing read them back, so a
 * character could weigh -6 lbs and a car could be built in the year -7.
 */
function requireBoundedNumber(definition: FieldDefinition, value: number): number {
  const { min, max, integer } = definition.config;

  if (integer === true && !Number.isInteger(value)) {
    throw validationError(`${definition.label} must be a whole number`);
  }
  if (typeof min === "number" && value < min) {
    throw validationError(`${definition.label} must be at least ${min}`);
  }
  if (typeof max === "number" && value > max) {
    throw validationError(`${definition.label} must be at most ${max}`);
  }
  return value;
}

function requireFiniteNumber(value: unknown, field: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw validationError(`${field} must be a number`);
  }
  return value;
}

function requireDate(value: unknown, label: string) {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw validationError(`${label} must be a valid date`);
  }
  return value;
}

function optionalBoolean(value: unknown, field: string) {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw validationError(`${field} must be a boolean`);
  }
  return value;
}

function optionalNumber(value: unknown, field: string) {
  if (value === undefined) return undefined;
  return requireFiniteNumber(value, field);
}

function optionalTextFormat(value: unknown): TextFormat | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (!isTextFormat(value)) {
    throw validationError(
      `config.format must be one of: ${Object.keys(textFormats).join(", ")}`
    );
  }
  return value;
}

function optionalPositiveInt(value: unknown, field: string) {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw validationError(`${field} must be a positive integer`);
  }
  return value;
}

function requireUuid(value: unknown, field: string) {
  const str = requireString(value, field);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str)) {
    throw validationError(`${field} must be a valid id`);
  }
  return str;
}

/** One auto-fill rule: copy a dataset entry's `from` field into the record's `to` field. */
export interface AutoFillRule {
  from: string;
  to: string;
}

function parseAutoFill(value: unknown): AutoFillRule[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw validationError("config.autoFill must be an array of { from, to } rules");
  }

  const seenTargets = new Set<string>();
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw validationError(`config.autoFill[${index}] must be an object`);
    }
    const rule = entry as Record<string, unknown>;
    const from = requireString(rule.from, `config.autoFill[${index}].from`);
    const to = requireString(rule.to, `config.autoFill[${index}].to`);
    // Each target field gets at most one source; a source may seed many targets.
    if (seenTargets.has(to)) {
      throw validationError(`config.autoFill maps to "${to}" more than once`);
    }
    seenTargets.add(to);
    return { from, to };
  });
}

/**
 * Resolve a lookup field's auto-fill into editable starting values for a record,
 * given the chosen dataset entry's values. Returned values are plain defaults the
 * user may overwrite — never locks. Empty source values are skipped so they don't
 * clobber a record field with a blank.
 */
export function resolveAutoFill(
  lookupConfig: Record<string, unknown>,
  entryValues: Record<string, unknown>
): Record<string, unknown> {
  const rules = (lookupConfig.autoFill as AutoFillRule[] | undefined) ?? [];
  const result: Record<string, unknown> = {};
  for (const rule of rules) {
    const value = entryValues[rule.from];
    if (value !== undefined && value !== null && value !== "") {
      result[rule.to] = value;
    }
  }
  return result;
}

function parseCurrency(value: unknown) {
  const str = requireString(value, "config.currency").toUpperCase();
  if (!/^[A-Z]{3}$/.test(str)) {
    throw validationError("config.currency must be a 3-letter currency code, e.g. USD");
  }
  return str;
}

function parseSelectOptions(value: unknown): SelectOption[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw validationError("A select field needs at least one option");
  }

  const seen = new Set<string>();
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw validationError(`config.options[${index}] must be an object`);
    }
    const option = entry as Record<string, unknown>;
    const optionValue = requireString(option.value, `config.options[${index}].value`);
    const label = typeof option.label === "string" && option.label.trim() !== ""
      ? option.label.trim()
      : optionValue;

    if (seen.has(optionValue)) {
      throw validationError(`Duplicate select option "${optionValue}"`);
    }
    seen.add(optionValue);

    return { value: optionValue, label };
  });
}

function pruneUndefined(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}
