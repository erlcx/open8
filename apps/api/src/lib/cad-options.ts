import { cadOptionColors, type CadOption, type CadOptionColor } from "@openten8/types";

import { validationError } from "./errors";
import { parseObject, requiredString } from "./parse";
import { slugify } from "./slug";

/** Discord shows at most 25 suggestions, so a longer list couldn't be offered there. */
const MAX_OPTIONS = 20;
const MAX_LABEL_LENGTH = 40;

/** The entries people can still pick. */
export function offeredOptions(options: CadOption[]): CadOption[] {
  return options.filter((option) => !option.removed);
}

export function optionLabel(options: CadOption[], key: string): string {
  return options.find((option) => option.key === key)?.label ?? key;
}

/**
 * A submitted key, checked against the entries people can still pick. When editing,
 * `current` is accepted too: the row may use an entry that was since removed.
 */
export function parseOptionKey(
  value: unknown,
  field: string,
  options: CadOption[],
  current?: string
): string {
  if (current !== undefined && value === current) return current;
  const offered = offeredOptions(options);
  if (typeof value !== "string" || !offered.some((option) => option.key === value)) {
    throw validationError(
      `Unknown ${field}. Choose one of: ${offered.map((option) => option.label).join(", ")}`
    );
  }
  return value;
}

/**
 * Turn an admin's edited list into the one to store. Entries arrive in order, new
 * ones without a key. Anything they left out stays at the end, marked removed, so
 * rows that use it keep its name and colour.
 */
export function parseOptionList(
  raw: unknown,
  field: string,
  current: CadOption[],
  { builtIn = [], hasDefault = false }: { builtIn?: readonly string[]; hasDefault?: boolean } = {}
): CadOption[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_OPTIONS) {
    throw validationError(`${field} must be a list of 1 to ${MAX_OPTIONS} entries`);
  }

  const drafts = raw.map((entry) => {
    const value = parseObject(entry);
    const color = value.color as CadOptionColor;
    if (!cadOptionColors.includes(color)) {
      throw validationError(`color must be one of: ${cadOptionColors.join(", ")}`);
    }
    if (value.key !== undefined && !current.some((option) => option.key === value.key)) {
      throw validationError(`${field} has an unknown key`);
    }
    return {
      key: value.key as string | undefined,
      label: requiredString(value.label, "Name", 1, MAX_LABEL_LENGTH),
      color,
      isDefault: hasDefault && value.isDefault === true
    };
  });

  if (hasDefault && drafts.filter((draft) => draft.isDefault).length !== 1) {
    throw validationError(`${field} needs exactly one default`);
  }

  const names = new Set<string>();
  const keys = new Set<string>();
  for (const { key, label } of drafts) {
    if (names.has(label.toLowerCase())) throw validationError(`"${label}" is in the list twice`);
    names.add(label.toLowerCase());
    if (key !== undefined && keys.has(key)) throw validationError(`${field} repeats a key`);
    if (key !== undefined) keys.add(key);
  }

  const missing = builtIn.find((key) => !keys.has(key));
  if (missing) {
    throw validationError(`"${optionLabel(current, missing)}" can't be removed`);
  }

  const next = drafts.map(({ key, label, color, isDefault }): CadOption => {
    const option = { label, color, ...(isDefault ? { isDefault } : {}) };
    if (key !== undefined) return { key, ...option };
    // Adding back something that was removed picks up the rows that still use it.
    const returning = current.find(
      (option) =>
        option.removed &&
        !keys.has(option.key) &&
        option.label.toLowerCase() === label.toLowerCase()
    );
    const created = returning?.key ?? newKey(label, [...keys, ...current.map((o) => o.key)]);
    keys.add(created);
    return { key: created, ...option };
  });

  const removed = current
    .filter((option) => !keys.has(option.key))
    .map(({ key, label, color }): CadOption => ({ key, label, color, removed: true }));
  return [...next, ...removed];
}

function newKey(label: string, taken: string[]): string {
  const root = slugify(label).replaceAll("-", "_") || "option";
  let key = root;
  for (let suffix = 2; taken.includes(key); suffix += 1) key = `${root}_${suffix}`;
  return key;
}
