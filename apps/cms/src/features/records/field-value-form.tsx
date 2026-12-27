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
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import { isTextFormat, matchesTextFormat, TEXT_VALUE_LIMIT, textFormats } from "@open8/types";

import { api, type DatasetEntry, type FieldDefinition } from "../../lib/api";
import { CommunityImagePicker } from "@open8/ui";
import { entryDetail, entryLabel } from "./entry-label";
import { currencySymbol } from "./field-value-display";
import { getAutoFillRules, getSelectOptions } from "./field-meta";

export type FieldValues = Record<string, unknown>;

interface FieldValueFormProps {
  fields: FieldDefinition[];
  values: FieldValues;
  onChange: (values: FieldValues) => void;
  /**
   * When set, picking a `lookup` entry seeds the configured auto-fill target
   * fields with that entry's values as editable starting values (mirrors the
   * backend's `resolveAutoFill`). Used for record creation, not dataset entries.
   */
  autoFill?: boolean;
}

/**
 * A dynamic form rendered from a field schema. Used to create/edit dataset
 * entries and record instances against their own fields.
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
      const multiline = field.config.multiline === true;
      // Mirror the server's ceiling so the limit is felt while typing rather than
      // discovered on save (the API enforces it either way).
      const configured = field.config.maxLength;
      const limit = Math.min(
        typeof configured === "number" ? configured : Number.POSITIVE_INFINITY,
        multiline ? TEXT_VALUE_LIMIT.multiline : TEXT_VALUE_LIMIT.single
      );
      const formatKey = isTextFormat(field.config.format) ? field.config.format : null;
      const format = formatKey ? textFormats[formatKey] : null;
      // The API rejects a mismatch either way; surfacing it here means a phone
      // number isn't retyped after a failed save.
      const invalid = formatKey !== null && text !== "" && !matchesTextFormat(formatKey, text);
      return multiline ? (
        <FieldControl>
          <Textarea
            value={text}
            maxLength={limit}
            onChange={(event) => onChange(event.target.value)}
            rows={3}
          />
        </FieldControl>
      ) : (
        <>
          <FieldControl>
            <Input
              value={text}
              maxLength={limit}
              inputMode={format?.inputMode}
              aria-invalid={invalid || undefined}
              onChange={(event) => onChange(event.target.value)}
            />
          </FieldControl>
          {invalid && format ? <p className="mt-1 text-xs text-destructive">{format.hint}</p> : null}
        </>
      );
    }
    case "number":
    case "money": {
      const symbol =
        field.type === "money" && typeof field.config.currency === "string"
          ? currencySymbol(field.config.currency)
          : null;
      const input = (
        <FieldControl>
          <Input
            type="number"
            className={symbol ? "min-w-0 flex-1" : undefined}
            value={typeof value === "number" ? value : ""}
            // The API is the authority on these bounds; mirroring them here just
            // means the spinner and the browser catch it before a failed save.
            min={typeof field.config.min === "number" ? field.config.min : undefined}
            max={typeof field.config.max === "number" ? field.config.max : undefined}
            step={field.config.integer === true ? 1 : undefined}
            onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))}
          />
        </FieldControl>
      );
      return symbol ? (
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          {symbol}
          {input}
        </span>
      ) : (
        input
      );
    }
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
      return (
        <FieldControl>
          <Switch checked={value === true} onCheckedChange={(checked) => onChange(checked)} />
        </FieldControl>
      );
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

function SelectValueInput({ field, value, onChange }: { field: FieldDefinition; value: unknown; onChange: (value: unknown) => void }) {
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
        <SelectValue placeholder="Choose one" />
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
    queryKey: ["community", "datasets", "detail", datasetId],
    queryFn: () => api.getDataset(datasetId),
    enabled: Boolean(datasetId)
  });

  const entries = dataset.data?.entries ?? [];
  const labelFields = dataset.data?.fields ?? [];

  if (!datasetId) {
    return <FieldDescription>No list is chosen for this field yet.</FieldDescription>;
  }
  if (dataset.isError) {
    return (
      <p className="text-xs text-destructive">
        Couldn't load the choices. {errorMessage(dataset.error)}
      </p>
    );
  }

  return (
    <Select
      value={typeof value === "string" ? value : ""}
      onValueChange={(entryId) => onChange(entryId, entries.find((entry) => entry.id === entryId))}
    >
      <SelectTrigger>
        <SelectValue placeholder={dataset.isPending ? "Loading…" : "Choose one"} />
      </SelectTrigger>
      <SelectContent>
        {entries.map((entry) => {
          const detail = entryDetail(entry, labelFields, dataset.data?.labelFieldKey);
          return (
            <SelectItem key={entry.id} value={entry.id}>
              <span className="flex flex-col">
                <span>{entryLabel(entry, labelFields, dataset.data?.labelFieldKey)}</span>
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
