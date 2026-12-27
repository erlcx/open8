import type { AutoFillRule, DatasetEntry, FieldDefinition, SelectOption } from "../../lib/api";

/** Owner-defined select options off a field's config (defensive against bad shapes). */
export function getSelectOptions(config: Record<string, unknown>): SelectOption[] {
  const options = config.options;
  if (!Array.isArray(options)) return [];
  return options.filter(
    (option): option is SelectOption =>
      Boolean(option) && typeof option === "object" && typeof (option as SelectOption).value === "string"
  );
}

/** Auto-fill mapping rules off a lookup field's config. */
export function getAutoFillRules(config: Record<string, unknown>): AutoFillRule[] {
  const rules = config.autoFill;
  if (!Array.isArray(rules)) return [];
  return rules.filter(
    (rule): rule is AutoFillRule =>
      Boolean(rule) && typeof rule === "object" && typeof (rule as AutoFillRule).from === "string"
  );
}

/** A readable label for a dataset entry, taken from its first filled field. */
export function entryLabel(entry: DatasetEntry, fields: FieldDefinition[]): string {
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
export function entryDetail(entry: DatasetEntry, fields: FieldDefinition[]): string | null {
  const shown = entryLabel(entry, fields);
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
