import { useQuery } from "@tanstack/react-query";

import { api, type FieldDefinition } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/dates";
import { entryName, getSelectOptions } from "./field-meta";

/** A filled-in field value, read-only. */
export function FieldValueDisplay({ field, value }: { field: FieldDefinition; value: unknown }) {
  switch (field.type) {
    case "boolean":
      return <span>{value === true ? "Yes" : "No"}</span>;
    case "money":
      return <span className="tabular-nums">{formatMoney(field, value)}</span>;
    case "number":
      return <span className="tabular-nums">{String(value)}</span>;
    case "date":
      return <span>{(field.config.includeTime === true ? formatDateTime : formatDate)(String(value))}</span>;
    case "select": {
      const options = getSelectOptions(field.config);
      const labelFor = (entry: string) => options.find((option) => option.value === entry)?.label ?? entry;
      if (Array.isArray(value)) {
        return <span>{value.map((entry) => labelFor(String(entry))).join(", ")}</span>;
      }
      return <span>{labelFor(String(value))}</span>;
    }
    case "lookup":
      return <LookupValue field={field} entryId={String(value)} />;
    case "image":
      return <img src={String(value)} alt={field.label} className="size-16 rounded object-cover" />;
    default:
      return <span className="whitespace-pre-wrap break-words">{String(value)}</span>;
  }
}

/** "$250", or "250 credits" for a currency that isn't a real one. */
export function formatMoney(field: FieldDefinition, value: unknown): string {
  const { currency } = field.config;
  const amount = Number(value);
  if (Number.isNaN(amount)) return String(value);
  if (typeof currency !== "string" || !currency) return amount.toLocaleString("en-US");
  try {
    return amount.toLocaleString("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2
    });
  } catch {
    return `${amount.toLocaleString("en-US")} ${currency}`;
  }
}

/** The name of the list entry the value points at, such as the offence a citation is for. */
function LookupValue({ field, entryId }: { field: FieldDefinition; entryId: string }) {
  const datasetId = typeof field.config.datasetId === "string" ? field.config.datasetId : "";
  const dataset = useQuery({
    queryKey: ["cad", "datasets", datasetId],
    queryFn: () => api.getCadDataset(datasetId),
    enabled: Boolean(datasetId)
  });
  if (datasetId && dataset.isPending) {
    return <span className="text-muted-foreground">Loading…</span>;
  }
  if (dataset.isError) return <span className="text-muted-foreground">Couldn't load</span>;

  const entry = dataset.data?.entries.find((candidate) => candidate.id === entryId);
  if (!entry) return <span className="text-muted-foreground">No longer in the list</span>;
  return <span>{entryName(entry, dataset.data!.fields)}</span>;
}
