import type { FieldType } from "@open8/types";

import type { AutoFillRule, DatasetListItem, FieldDefinition, SelectOption } from "../../lib/api";

/**
 * What one of these is called where it's edited. Records, lists and licenses have *fields*,
 * each with a *name*. An application has *questions*.
 */
export type FieldNoun = "field" | "question";

export const FIELD_NOUNS: Record<
  FieldNoun,
  {
    one: string;
    add: string;
    edit: string;
    /** The box people type the wording into, and what to say when it's empty. */
    labelField: string;
    missing: string;
    placeholder: string;
    emptyTitle: string;
  }
> = {
  field: {
    one: "Field",
    add: "Add field",
    edit: "Edit field",
    labelField: "Name",
    missing: "Enter a name.",
    placeholder: "Date of birth",
    emptyTitle: "No fields yet"
  },
  question: {
    one: "Question",
    add: "Add question",
    edit: "Edit question",
    labelField: "Question",
    missing: "Write the question.",
    placeholder: "Why do you want to join?",
    emptyTitle: "No questions yet"
  }
};

/** The kinds of answer, most used first. */
export const FIELD_TYPES: Record<FieldType, { label: string; example: string }> = {
  text: { label: "Text", example: "Main Street" },
  select: { label: "Choice", example: "Valid or suspended" },
  lookup: { label: "From a list", example: "An offense" },
  number: { label: "Number", example: "42" },
  money: { label: "Money", example: "$250" },
  date: { label: "Date", example: "Mar 12, 2026" },
  boolean: { label: "Yes or no", example: "" },
  image: { label: "Picture", example: "A mugshot" }
};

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

/** What kind of answer a field takes, in a few words: "From a list, Penal Code". */
export function describeType(field: FieldDefinition, lists: DatasetListItem[]): string {
  return [FIELD_TYPES[field.type].label, detailOf(field, lists)].filter(Boolean).join(", ");
}

function detailOf({ type, config }: FieldDefinition, lists: DatasetListItem[]): string | null {
  switch (type) {
    case "money":
      return typeof config.currency === "string" && config.currency !== "USD" ? config.currency : null;
    case "select":
      return getSelectOptions(config)
        .map((option) => option.label)
        .join(" / ");
    case "lookup":
      return lists.find((list) => list.id === config.datasetId)?.name ?? null;
    case "text":
      return config.multiline === true ? "several lines" : null;
    case "date":
      return config.includeTime === true ? "with the time" : null;
    default:
      return null;
  }
}
