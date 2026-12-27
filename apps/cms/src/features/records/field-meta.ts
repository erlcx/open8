import type { FieldType } from "@openten8/types";

import type { AutoFillRule, DatasetListItem, FieldDefinition, SelectOption } from "../../lib/api";

/**
 * What one of these is called in the surface being edited. Records, datasets and
 * licenses build *fields*, each with a *label*. An application builds *questions* —
 * "Label" gave the person writing an application form no idea that the box they
 * were typing in was the question applicants would read.
 */
export type FieldNoun = "field" | "question";

export const FIELD_NOUNS: Record<
  FieldNoun,
  {
    /** Column header over the list, and the word in "Add …". */
    one: string;
    add: string;
    addTitle: string;
    editTitle: string;
    /** The text input people type the wording into. */
    labelField: string;
    emptyTitle: string;
    emptyDescription: string;
    emptyReadOnly: string;
    addDescription: string;
  }
> = {
  field: {
    one: "Field",
    add: "Add field",
    addTitle: "Add a field",
    editTitle: "Edit field",
    labelField: "Label",
    emptyTitle: "No custom fields yet",
    emptyDescription: "Add fields to capture the information your community cares about.",
    emptyReadOnly: "Custom fields configured for this record will appear here.",
    addDescription: "Add a custom field."
  },
  question: {
    one: "Question",
    add: "Add question",
    addTitle: "Add a question",
    editTitle: "Edit question",
    labelField: "Question",
    emptyTitle: "No questions yet",
    emptyDescription: "Add the questions applicants should answer.",
    emptyReadOnly: "Questions configured for this form will appear here.",
    addDescription: "Add a question for applicants to answer."
  }
};

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  money: "Money",
  date: "Date",
  boolean: "Yes / No",
  select: "Select",
  lookup: "Lookup",
  image: "Image"
};

export const FIELD_TYPE_OPTIONS: { value: FieldType; label: string; description: string }[] = [
  { value: "text", label: "Text", description: "Short or long text." },
  { value: "number", label: "Number", description: "A numeric value." },
  { value: "money", label: "Money", description: "A currency amount, like a fine." },
  { value: "date", label: "Date", description: "A date, optionally with a time." },
  { value: "boolean", label: "Yes / No", description: "A true / false toggle." },
  { value: "select", label: "Select", description: "Choose from a fixed option list." },
  { value: "lookup", label: "Lookup", description: "Reference an entry in a dataset." },
  { value: "image", label: "Image", description: "An uploaded image." }
];

export function getSelectOptions(config: Record<string, unknown>): SelectOption[] {
  const options = config.options;
  if (!Array.isArray(options)) return [];
  return options.filter(
    (option): option is SelectOption =>
      Boolean(option) && typeof option === "object" && typeof (option as SelectOption).value === "string"
  );
}

export function getAutoFillRules(config: Record<string, unknown>): AutoFillRule[] {
  const rules = config.autoFill;
  if (!Array.isArray(rules)) return [];
  return rules.filter(
    (rule): rule is AutoFillRule =>
      Boolean(rule) && typeof rule === "object" && typeof (rule as AutoFillRule).from === "string"
  );
}

/** A short, human description of a field's type-specific config for list rows. */
export function configSummary(field: FieldDefinition, datasets: DatasetListItem[]): string | null {
  switch (field.type) {
    case "money":
      return typeof field.config.currency === "string" ? field.config.currency : null;
    case "select": {
      const count = getSelectOptions(field.config).length;
      const multiple = field.config.multiple === true ? ", multiple" : "";
      return `${count} option${count === 1 ? "" : "s"}${multiple}`;
    }
    case "lookup": {
      const dataset = datasets.find((entry) => entry.id === field.config.datasetId);
      const name = dataset?.name ?? "Unbound dataset";
      const rules = getAutoFillRules(field.config).length;
      return rules > 0 ? `${name} · ${rules} auto-fill` : name;
    }
    case "text":
      return field.config.multiline === true ? "Multi-line" : null;
    case "date":
      return field.config.includeTime === true ? "With time" : null;
    default:
      return null;
  }
}
