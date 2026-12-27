import { DescriptionItem, DescriptionList } from "@open8/ui";

import type { FieldDefinition } from "../../lib/api";
import { SectionEmpty } from "../../components/section";
import { FieldValueDisplay } from "./field-value-display";

const isFilled = (value: unknown) =>
  value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);

/** The filled-in fields of a record, in the order the community set. */
export function FieldGrid({
  fields,
  values
}: {
  fields: FieldDefinition[];
  values: Record<string, unknown>;
}) {
  const filled = fields.filter((field) => isFilled(values[field.key]));
  if (filled.length === 0) return <SectionEmpty>No details filled in.</SectionEmpty>;

  return (
    <DescriptionList columns={2}>
      {filled.map((field) => (
        <DescriptionItem key={field.id} term={field.label}>
          <FieldValueDisplay field={field} value={values[field.key]} />
        </DescriptionItem>
      ))}
    </DescriptionList>
  );
}
