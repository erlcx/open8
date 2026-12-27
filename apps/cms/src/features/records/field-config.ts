import { isTextFormat, type FieldType } from "@open8/types";

import type { AutoFillRule, FieldDefinition, SelectOption } from "../../lib/api";
import { getAutoFillRules, getSelectOptions } from "./field-meta";

/** What a field's type can be told, as the form holds it. Each type uses its own part. */
export interface ConfigDraft {
  multiline: boolean;
  maxLength: string;
  /** Empty for any text. */
  format: string;
  min: string;
  max: string;
  integer: boolean;
  currency: string;
  includeTime: boolean;
  options: SelectOption[];
  multiple: boolean;
  datasetId: string;
  autoFill: AutoFillRule[];
}

const asInput = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : "";

export function toDraft(field: FieldDefinition | undefined): ConfigDraft {
  const config = field?.config ?? {};
  const options = getSelectOptions(config);
  return {
    multiline: config.multiline === true,
    maxLength: asInput(config.maxLength),
    format: isTextFormat(config.format) ? config.format : "",
    min: asInput(config.min),
    max: asInput(config.max),
    integer: config.integer === true,
    currency: typeof config.currency === "string" ? config.currency : "USD",
    includeTime: config.includeTime === true,
    // Two empty ones to write in: a choice needs at least that many to be one.
    options: options.length > 0 ? options : [newOption(), newOption()],
    multiple: config.multiple === true,
    datasetId: typeof config.datasetId === "string" ? config.datasetId : "",
    autoFill: getAutoFillRules(config)
  };
}

export const newOption = (): SelectOption => ({ value: "", label: "" });

/** What to save for a field of `type`, or why it can't be saved yet. */
export function toConfig(
  type: FieldType,
  draft: ConfigDraft
): { config: Record<string, unknown> } | { problem: string } {
  switch (type) {
    case "text":
      return {
        config: {
          multiline: draft.multiline,
          ...(draft.maxLength ? { maxLength: Number(draft.maxLength) } : {}),
          ...(draft.format ? { format: draft.format } : {})
        }
      };
    case "number":
      if (draft.min && draft.max && Number(draft.min) > Number(draft.max)) {
        return { problem: "The smallest number is bigger than the largest one." };
      }
      return {
        config: {
          integer: draft.integer,
          ...(draft.min ? { min: Number(draft.min) } : {}),
          ...(draft.max ? { max: Number(draft.max) } : {})
        }
      };
    case "money":
      return { config: { currency: draft.currency } };
    case "date":
      return { config: { includeTime: draft.includeTime } };
    case "select":
      return choices(draft);
    case "lookup":
      if (!draft.datasetId) return { problem: "Choose a list." };
      return {
        config: {
          datasetId: draft.datasetId,
          autoFill: draft.autoFill.filter((rule) => rule.from && rule.to)
        }
      };
    default:
      return { config: {} };
  }
}

function choices({ options, multiple }: ConfigDraft): ReturnType<typeof toConfig> {
  const filled = options
    .map((option) => ({ ...option, label: option.label.trim() }))
    .filter((option) => option.label);
  if (filled.length === 0) return { problem: "Write at least one choice." };
  const labels = new Set(filled.map((option) => option.label));
  if (labels.size !== filled.length) return { problem: "Two choices have the same name." };

  // Records keep an option's value, so it never changes once saved. A new one takes its
  // name, unless an option that was renamed still holds it.
  const taken = new Set(options.map((option) => option.value));
  return {
    config: {
      options: filled.map(({ value, label }) => ({
        value: value || (taken.has(label) ? crypto.randomUUID() : label),
        label
      })),
      multiple
    }
  };
}
