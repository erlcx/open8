import type { DatasetEntry, FieldDefinition } from "../../lib/api";

/**
 * A readable label for a dataset entry. The dataset's own `labelFieldKey` wins
 * when it's set and that field is filled; otherwise fall back to the first filled
 * field, which is the only sensible guess for a dataset nobody has configured.
 */
export function entryLabel(
  entry: DatasetEntry,
  fields: FieldDefinition[],
  labelFieldKey?: string | null
): string {
  if (labelFieldKey) {
    const preferred = readable(entry.values[labelFieldKey]);
    if (preferred) return preferred;
  }
  for (const field of fields) {
    const value = readable(entry.values[field.key]);
    if (value) return value;
  }
  return entry.id.slice(0, 8);
}

/**
 * The next filled field after the one {@link entryLabel} used, or null.
 *
 * A penal-code dataset holds a code and a title, and the picker only ever showed
 * the code — "PC 1001" and nothing else, so writing a citation meant knowing the
 * code book by heart. Showing this underneath the label gives the offence back.
 */
export function entryDetail(
  entry: DatasetEntry,
  fields: FieldDefinition[],
  labelFieldKey?: string | null
): string | null {
  const shown = entryLabel(entry, fields, labelFieldKey);
  for (const field of fields) {
    const value = readable(entry.values[field.key]);
    if (value && value !== shown) return value;
  }
  return null;
}

function readable(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}
