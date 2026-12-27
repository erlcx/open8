import { DescriptionList, TableCell, TableHead } from "@open8/ui";

import type { FieldDefinition } from "../../lib/api";
import { FieldValueDisplay, formatFieldValue, isReadable } from "../records/field-value-display";

type Values = Record<string, unknown>;

const inOrder = (fields: FieldDefinition[]) => [...fields].sort((a, b) => a.position - b.position);

/** Everything a record holds, in the order of its form. */
export function CustomFieldList({ fields, values }: { fields: FieldDefinition[]; values: Values }) {
  return (
    <DescriptionList
      columns={2}
      items={inOrder(fields).map((field) => ({
        key: field.id,
        term: field.label,
        description: <FieldValueDisplay field={field} value={values[field.key]} />
      }))}
    />
  );
}

/** The first fields that say something about these rows. They become the table's columns. */
export function columnFields(fields: FieldDefinition[], rows: { values: Values }[], count: number) {
  return inOrder(fields)
    .filter(isReadable)
    .filter((field) => rows.some((row) => formatFieldValue(field, row.values[field.key]) !== null))
    .slice(0, count);
}

export function FieldHeads({ columns }: { columns: FieldDefinition[] }) {
  return columns.map((field) => (
    <TableHead key={field.id} className="hidden md:table-cell">
      {field.label}
    </TableHead>
  ));
}

export function FieldCells({ columns, values }: { columns: FieldDefinition[]; values: Values }) {
  return columns.map((field) => (
    <TableCell key={field.id} className="hidden max-w-xs truncate text-muted-foreground md:table-cell">
      {formatFieldValue(field, values[field.key])}
    </TableCell>
  ));
}

/** The same columns in one line, under the row's name on a phone. */
export function FieldLine({ columns, values }: { columns: FieldDefinition[]; values: Values }) {
  const line = columns.flatMap((field) => formatFieldValue(field, values[field.key]) ?? []).join(" · ");
  return line ? <span className="block text-sm text-muted-foreground md:hidden">{line}</span> : null;
}
