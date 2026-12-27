import type { FieldType } from "@open8/types";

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
    placeholder: string;
    emptyTitle: string;
  }
> = {
  field: {
    one: "Field",
    add: "Add field",
    addTitle: "Add field",
    editTitle: "Edit field",
    labelField: "Label",
    placeholder: "Date of birth",
    emptyTitle: "No fields yet"
  },
  question: {
    one: "Question",
    add: "Add question",
    addTitle: "Add question",
    editTitle: "Edit question",
    labelField: "Question",
    placeholder: "Why do you want to join?",
    emptyTitle: "No questions yet"
  }
};

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  money: "Money",
  date: "Date",
  boolean: "Yes / No",
  select: "Choice",
  lookup: "Dataset entry",
  image: "Image"
};

export const FIELD_TYPE_OPTIONS: { value: FieldType; label: string; description: string }[] = [
  { value: "text", label: "Text", description: "A line or a longer note." },
  { value: "number", label: "Number", description: "A number, like a weight." },
  { value: "money", label: "Money", description: "An amount, like a fine." },
  { value: "date", label: "Date", description: "A date, optionally with a time." },
  { value: "boolean", label: "Yes / No", description: "A switch." },
  { value: "select", label: "Choice", description: "One or more from a list you write." },
  { value: "lookup", label: "Dataset entry", description: "One entry from a dataset, like an offense from the penal code." },
  { value: "image", label: "Image", description: "An uploaded picture." }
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
      const multiple = field.config.multiple === true ? ", pick several" : "";
      return `${count} option${count === 1 ? "" : "s"}${multiple}`;
    }
    case "lookup": {
      const dataset = datasets.find((entry) => entry.id === field.config.datasetId);
      const name = dataset?.name ?? "No dataset chosen";
      const rules = getAutoFillRules(field.config).length;
      return rules > 0 ? `${name}, fills in ${rules} more` : name;
    }
    case "text":
      return field.config.multiline === true ? "several lines" : null;
    case "date":
      return field.config.includeTime === true ? "with a time" : null;
    default:
      return null;
  }
}
