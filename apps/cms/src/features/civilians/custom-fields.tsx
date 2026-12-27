import { DescriptionList } from "@openten8/ui";

import type { FieldDefinition } from "../../lib/api";
import { FieldValueDisplay } from "../records/field-value-display";

interface CustomFieldListProps {
  fields: FieldDefinition[];
  values: Record<string, unknown>;
  columns?: 1 | 2;
}

/**
 * Read-only display of a record instance's custom field values, ordered by the
 * schema. Renders nothing when the schema has no fields.
 */
export function CustomFieldList({ fields, values, columns = 2 }: CustomFieldListProps) {
  const ordered = [...fields].sort((a, b) => a.position - b.position);
  if (ordered.length === 0) return null;

  return (
    <DescriptionList
      columns={columns}
      items={ordered.map((field) => ({
        key: field.id,
        term: field.label,
        description: <FieldValueDisplay field={field} value={values[field.key]} />
      }))}
    />
  );
}

/** A one-line summary of the first couple of filled custom fields, for table rows. */
export function customFieldSummary(fields: FieldDefinition[], values: Record<string, unknown>): string {
  const ordered = [...fields].sort((a, b) => a.position - b.position);
  const parts: string[] = [];
  for (const field of ordered) {
    // Image URLs and lookup ids don't read well inline; skip them in summaries.
    if (field.type === "image" || field.type === "lookup") continue;
    const value = values[field.key];
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      parts.push(`${field.label}: ${value.length} selected`);
    } else if (typeof value === "boolean") {
      parts.push(`${field.label}: ${value ? "Yes" : "No"}`);
    } else {
      parts.push(`${field.label}: ${String(value)}`);
    }
    if (parts.length === 2) break;
  }
  return parts.join(" · ");
}
