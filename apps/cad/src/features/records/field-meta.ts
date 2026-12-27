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

/** The entry by its first two filled fields, such as "Speeding, PC 1001". */
export function entryName(entry: DatasetEntry, fields: FieldDefinition[]): string {
  const [first, second] = fields
    .map((field) => readable(entry.values[field.key]))
    .filter((value) => value !== null);
  if (!first) return "Unnamed";
  return second && second !== first ? `${first}, ${second}` : first;
}

function readable(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}
