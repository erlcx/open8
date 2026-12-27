import { validationError } from "./errors";

/**
 * Small request-body primitives shared by the civilian-record routes
 * (characters, vehicles, licenses, records). Field-instance `values` are parsed
 * here only as a raw object; the schema engine ({@link normalizeFieldValues})
 * validates them against each record type's field definitions.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function parseObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

export function requiredString(value: unknown, field: string, minLength: number, maxLength: number) {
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

export function optionalNullableString(value: unknown, field: string, maxLength: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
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

export function requireUuid(value: unknown, field: string): string {
  if (!isUuid(value)) {
    throw validationError(`${field} must be a valid id`);
  }
  return value;
}

export function optionalUuid(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return requireUuid(value, field);
}

/** Pull a record instance's `values` object off a body, defaulting to empty. */
export function parseValues(body: Record<string, unknown>): Record<string, unknown> {
  if (body.values === undefined) {
    return {};
  }
  if (!body.values || typeof body.values !== "object" || Array.isArray(body.values)) {
    throw validationError("values must be an object");
  }
  return body.values as Record<string, unknown>;
}

export function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw validationError(`${field} must be a boolean`);
  }
  return value;
}

export function optionalQueryString(value: unknown, field: string, maxLength: number) {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw validationError(`${field} must be a string`);
  }
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLength) {
    throw validationError(`${field} must be at most ${maxLength} characters`);
  }
  return trimmed;
}

/** `#rrggbb`, and nothing else: these end up in stylesheets. */
export function optionalNullableHexColor(value: unknown, field: string) {
  if (value === undefined || value === null) return value;
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw validationError(`${field} must be a hex color like #2563eb`);
  }
  return value;
}
