import { useQuery } from "@tanstack/react-query";

import { api, type FieldDefinition } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/format";
import { entryLabel } from "./entry-label";
import { getSelectOptions } from "./field-meta";

/** Whether a field's value can be written out as text. */
export const isReadable = (field: FieldDefinition) => field.type !== "image" && field.type !== "lookup";

/** A stored value the way a person writes it, or null when there is none. */
export function formatFieldValue(field: FieldDefinition, value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;

  switch (field.type) {
    case "boolean":
      return value === true ? "Yes" : "No";
    case "money":
      return typeof value === "number" ? formatMoney(value, field.config.currency) : String(value);
    case "date": {
      // Someone typed this in, so what isn't a date is shown as they typed it.
      if (typeof value !== "string" || Number.isNaN(new Date(value).getTime())) return String(value);
      return field.config.includeTime === true ? formatDateTime(value) : formatDate(value);
    }
    case "select": {
      const options = getSelectOptions(field.config);
      const chosen = (Array.isArray(value) ? value : [value]).map(
        (entry) => options.find((option) => option.value === entry)?.label ?? String(entry)
      );
      return chosen.join(", ") || null;
    }
    default:
      return String(value);
  }
}

function formatMoney(amount: number, currency: unknown): string {
  if (typeof currency !== "string") return amount.toLocaleString();
  return amount.toLocaleString(undefined, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2
  });
}

/** A stored value: text, a picture, or the name of the dataset entry it points at. */
export function FieldValueDisplay({ field, value }: { field: FieldDefinition; value: unknown }) {
  if (typeof value === "string" && value !== "") {
    if (field.type === "image") {
      return <img src={value} alt={field.label} className="size-16 rounded object-cover" />;
    }
    if (field.type === "lookup") {
      return <LookupValue datasetId={field.config.datasetId} entryId={value} />;
    }
  }
  const text = isReadable(field) ? formatFieldValue(field, value) : null;
  if (text === null) return <span className="text-muted-foreground">—</span>;
  return <span className="whitespace-pre-line tabular-nums">{text}</span>;
}

function LookupValue({ datasetId, entryId }: { datasetId: unknown; entryId: string }) {
  const dataset = useQuery({
    queryKey: ["community", "datasets", "detail", datasetId],
    queryFn: () => api.getDataset(String(datasetId)),
    enabled: typeof datasetId === "string"
  });
  const entry = dataset.data?.entries.find((candidate) => candidate.id === entryId);
  if (dataset.data && entry) {
    return <span>{entryLabel(entry, dataset.data.fields, dataset.data.labelFieldKey)}</span>;
  }
  return (
    <span className="text-muted-foreground">
      {dataset.isLoading ? "Loading…" : dataset.isError ? "Couldn't load the entry" : "Removed entry"}
    </span>
  );
}
