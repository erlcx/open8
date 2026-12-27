import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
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
  SelectValue,
  Stack
} from "@open8/ui";
import { cadOptionColors, type CadOption, type CadOptionColor } from "@open8/types";

import type { CadOptionInput } from "../../lib/api";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";

/** The API's limit. */
const MAX_OPTIONS = 20;

const COLOR_NAMES: Record<CadOptionColor, string> = {
  neutral: "Grey",
  primary: "White",
  info: "Accent",
  success: "Green",
  warning: "Amber",
  destructive: "Red"
};

interface Row {
  /** React key; entries that aren't saved yet have no key of their own. */
  id: string;
  key?: string;
  label: string;
  color: CadOptionColor;
  isDefault?: boolean;
}

const toRows = (options: CadOption[]): Row[] =>
  options
    .filter((option) => !option.removed)
    .map(({ key, label, color, isDefault }) => ({ id: key, key, label, color, isDefault }));

const toInput = (rows: Row[]): CadOptionInput[] =>
  rows.map(({ key, label, color, isDefault }) => ({ key, label: label.trim(), color, isDefault }));

/** Edits one of the CAD's lists: names, colours and order. */
export function CadOptionsSection({
  icon,
  title,
  description,
  noun,
  example,
  options,
  builtIn = [],
  defaultLabel,
  saving,
  onSave
}: {
  icon: ReactNode;
  title: string;
  description: string;
  /** What one entry is called, e.g. "status". */
  noun: string;
  example: string;
  options: CadOption[];
  /** Keys of entries that can't be removed. */
  builtIn?: readonly string[];
  /** Set when one entry is the default: the label for choosing it. */
  defaultLabel?: string;
  saving: boolean;
  onSave: (options: CadOptionInput[]) => void;
}) {
  const [rows, setRows] = useState(() => toRows(options));

  useEffect(() => setRows(toRows(options)), [options]);

  const changed = JSON.stringify(toInput(rows)) !== JSON.stringify(toInput(toRows(options)));
  useUnsavedChanges(changed);

  function edit(id: string, change: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));
  }

  function move(index: number, by: -1 | 1) {
    setRows((current) => {
      const next = [...current];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row);
      return next;
    });
  }

  function setDefault(id: string) {
    setRows((current) =>
      current.map((row) => ({ ...row, isDefault: row.id === id ? true : undefined }))
    );
  }

  /** The entry below takes over as the default, or the one above at the end of the list. */
  function remove(index: number) {
    const heir = rows[index].isDefault ? rows[index + 1] ?? rows[index - 1] : undefined;
    setRows((current) => current.filter((_, position) => position !== index));
    if (heir) setDefault(heir.id);
  }

  return (
    <Card className="p-5">
      <form
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault();
          onSave(toInput(rows));
        }}
      >
        <Stack gap="md">
          <div className="flex items-center gap-2 [&_svg]:size-4 [&_svg]:text-muted-foreground">
            {icon}
            <h2 className="font-medium">{title}</h2>
          </div>
          <p className="text-sm text-muted-foreground">{description}</p>

          <ul className="space-y-2">
            {rows.map((row, index) => {
              const name = row.label.trim() || `new ${noun}`;
              return (
                <li key={row.id} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <Input
                    aria-label={`Name of ${name}`}
                    value={row.label}
                    onChange={(event) => edit(row.id, { label: event.target.value })}
                    placeholder={example}
                    maxLength={40}
                    required
                    autoFocus={row.key === undefined}
                  />
                  <Select
                    value={row.color}
                    onValueChange={(color) => edit(row.id, { color: color as CadOptionColor })}
                  >
                    <SelectTrigger aria-label={`Colour of ${name}`} className="w-32 shrink-0">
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
                  <div className="flex shrink-0 items-center gap-1">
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

          {defaultLabel ? (
            <Field>
              <FieldLabel>{defaultLabel}</FieldLabel>
              <Select value={rows.find((row) => row.isDefault)?.id} onValueChange={setDefault}>
                <SelectTrigger aria-label={defaultLabel} className="max-w-[12rem]">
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

          <div className="flex gap-2">
            <Button type="submit" loading={saving} disabled={!changed}>
              Save {title.toLowerCase()}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={rows.length >= MAX_OPTIONS}
              onClick={() =>
                setRows((current) => [
                  ...current,
                  { id: crypto.randomUUID(), label: "", color: "neutral" }
                ])
              }
            >
              <Plus aria-hidden />
              Add {noun}
            </Button>
          </div>
        </Stack>
      </form>
    </Card>
  );
}
