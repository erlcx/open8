import { useQuery } from "@tanstack/react-query";

import { api, type FieldDefinition } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/dates";
import { entryDetail, entryLabel, getSelectOptions } from "./field-meta";

/** A filled-in field value, read-only. */
export function FieldValueDisplay({ field, value }: { field: FieldDefinition; value: unknown }) {
  switch (field.type) {
    case "boolean":
      return <span>{value === true ? "Yes" : "No"}</span>;
    case "money": {
      const currency = typeof field.config.currency === "string" ? `${field.config.currency} ` : "";
      return (
        <span className="tabular-nums">
          {currency}
          {String(value)}
        </span>
      );
    }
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
  return (
    <span>
      {[entryLabel(entry, dataset.data!.fields), entryDetail(entry, dataset.data!.fields)]
        .filter(Boolean)
        .join(", ")}
    </span>
  );
}
