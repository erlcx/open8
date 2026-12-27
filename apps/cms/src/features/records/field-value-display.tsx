import type { FieldDefinition } from "../../lib/api";
import { getSelectOptions } from "./field-meta";
import { formatDate, formatDateTime } from "../../lib/format";

/** Render a stored field value for display in the dataset entry table. */
export function FieldValueDisplay({ field, value }: { field: FieldDefinition; value: unknown }) {
  if (value === undefined || value === null || value === "") {
    return <span className="text-muted-foreground">—</span>;
  }

  switch (field.type) {
    case "boolean":
      return <span>{value === true ? "Yes" : "No"}</span>;
    case "money": {
      const currency = typeof field.config.currency === "string" ? `${field.config.currency} ` : "";
      return <span className="tabular-nums">{currency}{String(value)}</span>;
    }
    case "number":
      return <span className="tabular-nums">{String(value)}</span>;
    case "date":
      return <span>{formatFieldDate(value, field.config.includeTime === true)}</span>;
    case "select": {
      const options = getSelectOptions(field.config);
      const labelFor = (entry: string) => options.find((option) => option.value === entry)?.label ?? entry;
      if (Array.isArray(value)) {
        return <span>{value.map((entry) => labelFor(String(entry))).join(", ")}</span>;
      }
      return <span>{labelFor(String(value))}</span>;
    }
    case "image":
      return typeof value === "string" ? (
        <img src={value} alt={field.label} className="size-8 rounded object-cover" />
      ) : (
        <span className="text-muted-foreground">—</span>
      );
    default:
      return <span className="truncate">{String(value)}</span>;
  }
}

/**
 * Field values are user data, so an unparseable one is shown as it was stored
 * rather than swallowed — otherwise the shared formats apply here too.
 */
function formatFieldDate(value: unknown, includeTime: boolean): string {
  if (typeof value !== "string") return "—";
  if (Number.isNaN(new Date(value).getTime())) return value;
  return includeTime ? formatDateTime(value) : formatDate(value);
}
