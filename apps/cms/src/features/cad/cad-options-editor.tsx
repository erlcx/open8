import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Field,
  FieldLabel,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@open8/ui";
import { cadOptionColors, type CadOption, type CadOptionColor } from "@open8/types";

import type { CadOptionInput } from "../../lib/api";

/** The API's limit. */
const MAX_OPTIONS = 20;

const COLOR_NAMES: Record<CadOptionColor, string> = {
  neutral: "Grey",
  primary: "Your color",
  info: "Blue",
  success: "Green",
  warning: "Amber",
  destructive: "Red"
};

export interface OptionRow {
  /** React key; entries that aren't saved yet have no key of their own. */
  id: string;
  key?: string;
  label: string;
  color: CadOptionColor;
  isDefault?: true;
}

export const toRows = (options: CadOption[]): OptionRow[] =>
  options
    .filter((option) => !option.removed)
    .map(({ key, label, color, isDefault }) => ({
      id: key,
      key,
      label,
      color,
      isDefault: isDefault || undefined
    }));

export const toInput = (rows: OptionRow[]): CadOptionInput[] =>
  rows.map(({ key, label, color, isDefault }) => ({ key, label: label.trim(), color, isDefault }));

/** Edits one of the CAD's lists: names, colours and order. */
export function CadOptionsEditor({
  noun,
  example,
  rows,
  onChange,
  builtIn = [],
  defaultLabel
}: {
  /** What one entry is called, e.g. "status". */
  noun: string;
  example: string;
  rows: OptionRow[];
  onChange: (rows: OptionRow[]) => void;
  /** Keys of entries that can't be removed. */
  builtIn?: readonly string[];
  /** Set when one entry is the default: the label for choosing it. */
  defaultLabel?: string;
}) {
  const edit = (id: string, change: Partial<OptionRow>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...change } : row)));

  const withDefault = (list: OptionRow[], id: string): OptionRow[] =>
    list.map((row) => ({ ...row, isDefault: row.id === id ? true : undefined }));

  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    const [row] = next.splice(index, 1);
    next.splice(index + by, 0, row);
    onChange(next);
  }

  /** The entry below takes over as the default, or the one above at the end of the list. */
  function remove(index: number) {
    const heir = rows[index].isDefault ? rows[index + 1] ?? rows[index - 1] : undefined;
    const rest = rows.filter((_, position) => position !== index);
    onChange(heir ? withDefault(rest, heir.id) : rest);
  }

  return (
    <Card>
      <ul className="divide-y divide-border">
        {rows.map((row, index) => {
          const name = row.label.trim() || `new ${noun}`;
          return (
            <li key={row.id} className="flex flex-wrap items-center gap-2 py-2 pl-5 pr-3 sm:flex-nowrap">
              <Input
                aria-label={`Name of ${name}`}
                value={row.label}
                onChange={(event) => edit(row.id, { label: event.target.value })}
                placeholder={example}
                maxLength={40}
                autoFocus={row.key === undefined}
              />
              <Select
                value={row.color}
                onValueChange={(color) => edit(row.id, { color: color as CadOptionColor })}
              >
                <SelectTrigger aria-label={`Color of ${name}`} className="w-36 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {cadOptionColors.map((color) => (
                    <SelectItem key={color} value={color}>
                      <Badge variant={color}>{COLOR_NAMES[color]}</Badge>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Move ${name} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ChevronUp />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Move ${name} down`}
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ChevronDown />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Remove ${name}`}
                  disabled={rows.length === 1 || builtIn.includes(row.key ?? "")}
                  onClick={() => remove(index)}
                >
                  <Trash2 />
                </IconButton>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border px-5 py-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={rows.length >= MAX_OPTIONS}
          onClick={() => onChange([...rows, { id: crypto.randomUUID(), label: "", color: "neutral" }])}
        >
          Add {noun}
        </Button>
        {defaultLabel ? (
          <Field className="flex-row items-center gap-3">
            <FieldLabel className="whitespace-nowrap">{defaultLabel}</FieldLabel>
            <Select
              value={rows.find((row) => row.isDefault)?.id}
              onValueChange={(id) => onChange(withDefault(rows, id))}
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {rows.map((row) => (
                  <SelectItem key={row.id} value={row.id}>
                    {row.label.trim() || `New ${noun}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
      </div>
    </Card>
  );
}
