import { useQuery } from "@tanstack/react-query";
import {
  Checkbox,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Switch,
  Textarea
} from "@openten8/ui";

import { api, type DatasetEntry, type FieldDefinition } from "../../lib/api";
import { CommunityImagePicker } from "@openten8/ui";
import { entryDetail, entryLabel, getAutoFillRules, getSelectOptions } from "./field-meta";

export type FieldValues = Record<string, unknown>;

interface FieldValueFormProps {
  fields: FieldDefinition[];
  values: FieldValues;
  onChange: (values: FieldValues) => void;
  /**
   * When set, picking a `lookup` entry seeds the configured auto-fill target
   * fields with that entry's values as editable starting values (mirrors the
   * backend's `resolveAutoFill`). Used for record creation (e.g. penal code → fine).
   */
  autoFill?: boolean;
}

/**
 * A dynamic form rendered from an owner-configured field schema — the CAD's
 * staff create/edit surface for a character/vehicle/record's custom fields.
 * Renders the community's configured fields, never a hardcoded form.
 */
export function FieldValueForm({ fields, values, onChange, autoFill }: FieldValueFormProps) {
  function set(key: string, value: unknown) {
    onChange({ ...values, [key]: value });
  }

  // A lookup pick sets its own value and seeds auto-fill targets in one update,
  // so the seeded starting values aren't lost to a stale snapshot.
  function setLookup(field: FieldDefinition, value: unknown, entry: DatasetEntry | undefined) {
    if (autoFill && entry) {
      onChange({ ...values, ...resolveAutoFill(field, entry), [field.key]: value });
    } else {
      set(field.key, value);
    }
  }

  if (fields.length === 0) {
    return null;
  }

  return (
    <Stack gap="md">
      {fields.map((field) => (
        <Field key={field.id} required={field.required}>
          <FieldLabel>{field.label}</FieldLabel>
          <FieldValueInput
            field={field}
            value={values[field.key]}
            onChange={(value, entry) =>
              field.type === "lookup" ? setLookup(field, value, entry) : set(field.key, value)
            }
          />
          {field.helpText ? <FieldDescription>{field.helpText}</FieldDescription> : null}
        </Field>
      ))}
    </Stack>
  );
}

/** Client mirror of the backend auto-fill: copy non-empty mapped entry values. */
function resolveAutoFill(field: FieldDefinition, entry: DatasetEntry): FieldValues {
  const result: FieldValues = {};
  for (const rule of getAutoFillRules(field.config)) {
    const value = entry.values[rule.from];
    if (value !== undefined && value !== null && value !== "") {
      result[rule.to] = value;
    }
  }
  return result;
}

interface FieldValueInputProps {
  field: FieldDefinition;
  value: unknown;
  /** `entry` is supplied only by the lookup input, to drive auto-fill. */
  onChange: (value: unknown, entry?: DatasetEntry) => void;
}

function FieldValueInput({ field, value, onChange }: FieldValueInputProps) {
  switch (field.type) {
    case "text": {
      const text = typeof value === "string" ? value : "";
      return field.config.multiline === true ? (
        <FieldControl>
          <Textarea value={text} onChange={(event) => onChange(event.target.value)} rows={3} />
        </FieldControl>
      ) : (
        <FieldControl>
          <Input value={text} onChange={(event) => onChange(event.target.value)} />
        </FieldControl>
      );
    }
    case "number":
    case "money":
      return (
        <FieldControl>
          <Input
            type="number"
            value={typeof value === "number" ? value : ""}
            // The API is the authority on these bounds; mirroring them here just
            // means the spinner and the browser catch it before a failed save.
            min={typeof field.config.min === "number" ? field.config.min : undefined}
            max={typeof field.config.max === "number" ? field.config.max : undefined}
            step={field.config.integer === true ? 1 : undefined}
            onChange={(event) =>
              onChange(event.target.value === "" ? undefined : Number(event.target.value))
            }
            placeholder={
              field.type === "money" && typeof field.config.currency === "string"
                ? field.config.currency
                : undefined
            }
          />
        </FieldControl>
      );
    case "date":
      return (
        <FieldControl>
          <Input
            type={field.config.includeTime === true ? "datetime-local" : "date"}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => onChange(event.target.value || undefined)}
          />
        </FieldControl>
      );
    case "boolean":
      return <Switch checked={value === true} onCheckedChange={(checked) => onChange(checked)} />;
    case "select":
      return <SelectValueInput field={field} value={value} onChange={onChange} />;
    case "image":
      return (
        <CommunityImagePicker
          api={api}
          scope="record_image"
          fieldKey={field.key}
          value={typeof value === "string" ? value : null}
          onChange={(url) => onChange(url ?? undefined)}
        />
      );
    case "lookup":
      return <LookupValueInput field={field} value={value} onChange={onChange} />;
    default:
      return null;
  }
}

function SelectValueInput({
  field,
  value,
  onChange
}: {
  field: FieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const options = getSelectOptions(field.config);

  if (field.config.multiple === true) {
    const selected = Array.isArray(value) ? (value as string[]) : [];
    return (
      <Stack gap="sm">
        {options.map((option) => (
          <label key={option.value} className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox
              checked={selected.includes(option.value)}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? [...selected, option.value]
                    : selected.filter((entry) => entry !== option.value)
                )
              }
            />
            {option.label}
          </label>
        ))}
      </Stack>
    );
  }

  return (
    <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue placeholder="Choose…" />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function LookupValueInput({
  field,
  value,
  onChange
}: {
  field: FieldDefinition;
  value: unknown;
  onChange: (value: unknown, entry?: DatasetEntry) => void;
}) {
  const datasetId = typeof field.config.datasetId === "string" ? field.config.datasetId : "";
  const dataset = useQuery({
    queryKey: ["cad", "datasets", datasetId],
    queryFn: () => api.getCadDataset(datasetId),
    enabled: Boolean(datasetId)
  });

  const entries: DatasetEntry[] = dataset.data?.entries ?? [];
  const labelFields = dataset.data?.fields ?? [];

  if (!datasetId) {
    return <FieldDescription>This lookup isn't bound to a dataset yet.</FieldDescription>;
  }

  return (
    <Select
      value={typeof value === "string" ? value : ""}
      onValueChange={(entryId) => onChange(entryId, entries.find((entry) => entry.id === entryId))}
    >
      <SelectTrigger>
        <SelectValue placeholder={dataset.isPending ? "Loading…" : "Choose an entry…"} />
      </SelectTrigger>
      <SelectContent>
        {entries.map((entry) => {
          const detail = entryDetail(entry, labelFields);
          return (
            <SelectItem key={entry.id} value={entry.id}>
              <span className="flex flex-col">
                <span>{entryLabel(entry, labelFields)}</span>
                {detail ? (
                  <span className="text-xs text-muted-foreground">{detail}</span>
                ) : null}
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
