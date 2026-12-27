import { ListChecks } from "lucide-react";
import { DescriptionItem, DescriptionList } from "@openten8/ui";

import type { FieldDefinition } from "../../lib/api";
import { SectionEmpty } from "../workspace/section";
import { FieldValueDisplay } from "./field-value-display";

/**
 * The owner-configured field values of a record (civilian, vehicle, warrant, …),
 * rendered through the shared `DescriptionList`. The civilian, vehicle, and LEO
 * record panels each used to hand-roll the same `<dl>`.
 */
export function FieldGrid({
  fields,
  values
}: {
  fields: FieldDefinition[];
  values: Record<string, unknown>;
}) {
  if (fields.length === 0) {
    return (
      <SectionEmpty
        icon={<ListChecks aria-hidden />}
        title="No custom fields"
        description="This community hasn't configured any fields for this record type."
      />
    );
  }

  return (
    <DescriptionList columns={2}>
      {fields.map((field) => (
        <DescriptionItem key={field.id} term={field.label}>
          <FieldValueDisplay field={field} value={values[field.key]} />
        </DescriptionItem>
      ))}
    </DescriptionList>
  );
}
