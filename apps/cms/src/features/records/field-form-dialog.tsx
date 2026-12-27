import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { isTextFormat, textFormats, type FieldType } from "@open8/types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Switch,
  Textarea,
  useToast
} from "@open8/ui";

import { api, type AutoFillRule, type FieldDefinition, type SelectOption } from "../../lib/api";
import { useDatasets } from "../../lib/datasets";
import { useCreateField, useUpdateField, type FieldScopeRef } from "../../lib/field-schema";
import { errorMessage } from "@open8/api-client";
import {
  FIELD_NOUNS,
  FIELD_TYPE_LABELS,
  FIELD_TYPE_OPTIONS,
  getAutoFillRules,
  getSelectOptions,
  type FieldNoun
} from "./field-meta";

/** Radix Select has no empty-string value, so "no format" needs a sentinel. */
const FORMAT_NONE = "__any__";

interface FieldFormDialogProps {
  scope: FieldScopeRef;
  /** Existing fields in this scope — auto-fill targets for lookup fields. */
  existingFields: FieldDefinition[];
  /** When provided, edits this field instead of creating one. */
  field?: FieldDefinition;
  trigger?: React.ReactNode;
  /** What these are called here. Applications call them questions; see {@link FIELD_NOUNS}. */
  noun?: FieldNoun;
}

export function FieldFormDialog({ trigger, ...form }: FieldFormDialogProps) {
  const [open, setOpen] = useState(false);
  const words = FIELD_NOUNS[form.noun ?? "field"];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            {words.add}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <FieldForm {...form} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so every opening starts from the saved values. */
function FieldForm({
  scope,
  existingFields,
  field,
  noun = "field",
  onClose
}: Omit<FieldFormDialogProps, "trigger"> & { onClose: () => void }) {
  const words = FIELD_NOUNS[noun];
  const isEdit = Boolean(field);
  const { toast } = useToast();
  const create = useCreateField(scope);
  const update = useUpdateField(scope);
  const mutation = isEdit ? update : create;

  const [label, setLabel] = useState(field?.label ?? "");
  const [type, setType] = useState<FieldType>(field?.type ?? "text");
  const [required, setRequired] = useState(field?.required ?? false);
  const [helpText, setHelpText] = useState(field?.helpText ?? "");
  const [labelError, setLabelError] = useState<string | undefined>(undefined);
  const [configError, setConfigError] = useState<string | undefined>(undefined);

  // Type-specific config (only the active type's fields are read on submit).
  const initialConfig = field?.config ?? {};
  const [multiline, setMultiline] = useState(initialConfig.multiline === true);
  const [maxLength, setMaxLength] = useState(numberToInput(initialConfig.maxLength));
  const [format, setFormat] = useState(isTextFormat(initialConfig.format) ? initialConfig.format : "");
  const [numberMin, setNumberMin] = useState(numberToInput(initialConfig.min));
  const [numberMax, setNumberMax] = useState(numberToInput(initialConfig.max));
  const [integer, setInteger] = useState(initialConfig.integer === true);
  const [currency, setCurrency] = useState(
    typeof initialConfig.currency === "string" ? initialConfig.currency : "USD"
  );
  const [includeTime, setIncludeTime] = useState(initialConfig.includeTime === true);
  const [options, setOptions] = useState<SelectOption[]>(getSelectOptions(initialConfig));
  const [multiple, setMultiple] = useState(initialConfig.multiple === true);
  const [datasetId, setDatasetId] = useState(
    typeof initialConfig.datasetId === "string" ? initialConfig.datasetId : ""
  );
  const [autoFill, setAutoFill] = useState<AutoFillRule[]>(getAutoFillRules(initialConfig));

  const datasets = useDatasets();
  // The bound dataset's fields are the auto-fill sources.
  const boundDataset = useQuery({
    queryKey: ["community", "datasets", "detail", datasetId],
    queryFn: () => api.getDataset(datasetId),
    enabled: type === "lookup" && Boolean(datasetId)
  });
  const sourceFields = boundDataset.data?.fields ?? [];
  const targetFields = existingFields.filter((candidate) => candidate.id !== field?.id);

  function buildConfig(): Record<string, unknown> | null {
    setConfigError(undefined);
    switch (type) {
      case "text":
        return {
          multiline,
          ...(maxLength.trim() ? { maxLength: Number(maxLength) } : {}),
          ...(format ? { format } : {})
        };
      case "number":
        return {
          integer,
          ...(numberMin.trim() ? { min: Number(numberMin) } : {}),
          ...(numberMax.trim() ? { max: Number(numberMax) } : {})
        };
      case "money": {
        const code = currency.trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(code)) {
          setConfigError("Enter a currency as three letters, like USD.");
          return null;
        }
        return { currency: code };
      }
      case "date":
        return { includeTime };
      case "select": {
        const labels = options.map((option) => option.label.trim()).filter(Boolean);
        if (labels.length === 0) {
          setConfigError("Add at least one option.");
          return null;
        }
        if (new Set(labels).size !== labels.length) {
          setConfigError("Two options have the same name.");
          return null;
        }
        // Records keep an option's value, so it never changes once saved. A new one takes its
        // name, unless an option that was renamed still holds it.
        const taken = new Set(options.map((option) => option.value));
        const cleaned = options
          .map((option) => ({ ...option, label: option.label.trim() }))
          .filter((option) => option.label)
          .map((option) => ({
            value: option.value || (taken.has(option.label) ? crypto.randomUUID() : option.label),
            label: option.label
          }));
        return { options: cleaned, multiple };
      }
      case "lookup": {
        if (!datasetId) {
          setConfigError("Choose a dataset.");
          return null;
        }
        const rules = autoFill.filter((rule) => rule.from && rule.to);
        return { datasetId, autoFill: rules };
      }
      case "boolean":
      case "image":
        return {};
      default:
        return {};
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedLabel = label.trim();
    if (trimmedLabel.length < 1) {
      setLabelError(`Enter the ${words.labelField.toLowerCase()}.`);
      return;
    }
    setLabelError(undefined);

    const config = buildConfig();
    if (config === null) return;

    const helpValue = helpText.trim() || null;

    if (isEdit && field) {
      update.mutate(
        { fieldId: field.id, input: { label: trimmedLabel, required, helpText: helpValue, config } },
        {
          onSuccess: () => {
            toast({ title: `${words.one} updated`, variant: "success" });
            onClose();
          }
        }
      );
    } else {
      create.mutate(
        { label: trimmedLabel, type, required, helpText: helpValue, config },
        {
          onSuccess: () => {
            toast({ title: `Added ${trimmedLabel}`, variant: "success" });
            onClose();
          }
        }
      );
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        <DialogHeader>
          <DialogTitle>{isEdit ? words.editTitle : words.addTitle}</DialogTitle>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>{`Couldn't save the ${words.one.toLowerCase()}`}</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <Field required error={labelError}>
          <FieldLabel>{words.labelField}</FieldLabel>
          <FieldControl>
            <Input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder={words.placeholder}
              autoFocus
              maxLength={80}
              required
            />
          </FieldControl>
        </Field>

        <Field>
          <FieldLabel>Type</FieldLabel>
          {isEdit ? (
            <FieldControl>
              <Input value={FIELD_TYPE_LABELS[type]} disabled readOnly />
            </FieldControl>
          ) : (
            <Select value={type} onValueChange={(value) => setType(value as FieldType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FIELD_TYPE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {!isEdit ? (
            <FieldDescription>
              {FIELD_TYPE_OPTIONS.find((option) => option.value === type)?.description}
            </FieldDescription>
          ) : null}
        </Field>

        <TypeConfigEditor
          type={type}
          configError={configError}
          text={{ multiline, setMultiline, maxLength, setMaxLength, format, setFormat }}
          number={{ numberMin, setNumberMin, numberMax, setNumberMax, integer, setInteger }}
          money={{ currency, setCurrency }}
          date={{ includeTime, setIncludeTime }}
          select={{ options, setOptions, multiple, setMultiple }}
          lookup={{
            datasetId,
            setDatasetId: (value) => {
              setDatasetId(value);
              setAutoFill([]);
            },
            datasets: datasets.data ?? [],
            loadError: datasets.error ?? boundDataset.error,
            autoFill,
            setAutoFill,
            sourceFields,
            targetFields
          }}
        />

        <ToggleRow label="Has to be filled in" checked={required} onChange={setRequired} />

        <Field>
          <FieldLabel>Help text</FieldLabel>
          <FieldControl>
            <Textarea
              value={helpText}
              onChange={(event) => setHelpText(event.target.value)}
              rows={2}
              maxLength={500}
              placeholder="As it appears on their driver's license"
            />
          </FieldControl>
        </Field>

        {field ? (
          <details className="text-sm text-muted-foreground">
            <summary className="w-fit cursor-pointer rounded-sm font-medium outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              Advanced
            </summary>
            <p className="mt-2">
              Saved as <code className="text-foreground">{field.key}</code>. That stays the same when you
              rename it.
            </p>
          </details>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {isEdit ? "Save changes" : words.add}
          </Button>
        </DialogFooter>
      </Stack>
    </form>
  );
}

interface TypeConfigEditorProps {
  type: FieldType;
  configError?: string;
  text: {
    multiline: boolean;
    setMultiline: (v: boolean) => void;
    maxLength: string;
    setMaxLength: (v: string) => void;
    format: string;
    setFormat: (v: string) => void;
  };
  number: {
    numberMin: string;
    setNumberMin: (v: string) => void;
    numberMax: string;
    setNumberMax: (v: string) => void;
    integer: boolean;
    setInteger: (v: boolean) => void;
  };
  money: { currency: string; setCurrency: (v: string) => void };
  date: { includeTime: boolean; setIncludeTime: (v: boolean) => void };
  select: {
    options: SelectOption[];
    setOptions: (v: SelectOption[]) => void;
    multiple: boolean;
    setMultiple: (v: boolean) => void;
  };
  lookup: LookupConfigEditorProps;
}

function TypeConfigEditor({ type, configError, text, number, money, date, select, lookup }: TypeConfigEditorProps) {
  return (
    <div className="empty:hidden">
      {type === "text" ? (
        <Stack gap="sm">
          <ToggleRow label="Several lines" checked={text.multiline} onChange={text.setMultiline} />
          <Field>
            <FieldLabel>Longest answer, in characters</FieldLabel>
            <FieldControl>
              <Input
                type="number"
                min={1}
                value={text.maxLength}
                onChange={(event) => text.setMaxLength(event.target.value)}
                placeholder="No limit"
              />
            </FieldControl>
          </Field>
          <Field>
            <FieldLabel>Format</FieldLabel>
            <FieldControl>
              <Select
                value={text.format || FORMAT_NONE}
                onValueChange={(value) => text.setFormat(value === FORMAT_NONE ? "" : value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FORMAT_NONE}>Any text</SelectItem>
                  {Object.entries(textFormats).map(([key, spec]) => (
                    <SelectItem key={key} value={key}>
                      {spec.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FieldControl>
            {isTextFormat(text.format) ? (
              <FieldDescription>{textFormats[text.format].hint}</FieldDescription>
            ) : null}
          </Field>
        </Stack>
      ) : null}

      {type === "number" ? (
        <Stack gap="sm">
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel>Minimum</FieldLabel>
              <FieldControl>
                <Input
                  type="number"
                  value={number.numberMin}
                  onChange={(event) => number.setNumberMin(event.target.value)}
                  placeholder="None"
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Maximum</FieldLabel>
              <FieldControl>
                <Input
                  type="number"
                  value={number.numberMax}
                  onChange={(event) => number.setNumberMax(event.target.value)}
                  placeholder="None"
                />
              </FieldControl>
            </Field>
          </div>
          <ToggleRow label="Whole numbers only" checked={number.integer} onChange={number.setInteger} />
        </Stack>
      ) : null}

      {type === "money" ? (
        <Field>
          <FieldLabel>Currency</FieldLabel>
          <FieldControl>
            <Input
              value={money.currency}
              onChange={(event) => money.setCurrency(event.target.value.toUpperCase())}
              maxLength={3}
              placeholder="USD"
              className="uppercase"
            />
          </FieldControl>
          <FieldDescription>Three letters, like USD or EUR.</FieldDescription>
        </Field>
      ) : null}

      {type === "date" ? (
        <ToggleRow label="Include a time" checked={date.includeTime} onChange={date.setIncludeTime} />
      ) : null}

      {type === "select" ? (
        <SelectOptionsEditor
          options={select.options}
          setOptions={select.setOptions}
          multiple={select.multiple}
          setMultiple={select.setMultiple}
        />
      ) : null}

      {type === "lookup" ? <LookupConfigEditor {...lookup} /> : null}

      {configError ? <p className="mt-2 text-sm text-destructive">{configError}</p> : null}
    </div>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function SelectOptionsEditor({
  options,
  setOptions,
  multiple,
  setMultiple
}: {
  options: SelectOption[];
  setOptions: (v: SelectOption[]) => void;
  multiple: boolean;
  setMultiple: (v: boolean) => void;
}) {
  function update(index: number, patch: Partial<SelectOption>) {
    setOptions(options.map((option, i) => (i === index ? { ...option, ...patch } : option)));
  }

  return (
    <Stack gap="sm">
      <p className="text-sm font-medium text-foreground">Options</p>
      {options.length > 0 ? (
        <Stack gap="sm">
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                value={option.label}
                onChange={(event) => update(index, { label: event.target.value })}
                placeholder="Suspended"
                aria-label={`Option ${index + 1}`}
              />
              <IconButton
                type="button"
                size="sm"
                variant="ghost"
                label={`Remove option ${index + 1}`}
                onClick={() => setOptions(options.filter((_, i) => i !== index))}
              >
                <Trash2 />
              </IconButton>
            </div>
          ))}
        </Stack>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="self-start"
        onClick={() => setOptions([...options, { value: "", label: "" }])}
      >
        Add option
      </Button>
      <ToggleRow label="Allow more than one" checked={multiple} onChange={setMultiple} />
    </Stack>
  );
}

interface LookupConfigEditorProps {
  datasetId: string;
  setDatasetId: (v: string) => void;
  datasets: { id: string; name: string }[];
  /** Why the datasets or the chosen one's fields couldn't be loaded. */
  loadError: Error | null;
  autoFill: AutoFillRule[];
  setAutoFill: (v: AutoFillRule[]) => void;
  sourceFields: FieldDefinition[];
  targetFields: FieldDefinition[];
}

function LookupConfigEditor({
  datasetId,
  setDatasetId,
  datasets,
  loadError,
  autoFill,
  setAutoFill,
  sourceFields,
  targetFields
}: LookupConfigEditorProps) {
  function update(index: number, patch: Partial<AutoFillRule>) {
    setAutoFill(autoFill.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  }

  return (
    <Stack gap="sm">
      <Field>
        <FieldLabel>Dataset</FieldLabel>
        {loadError ? (
          <p className="text-xs text-destructive">
            Couldn't load the datasets. {errorMessage(loadError)}
          </p>
        ) : datasets.length === 0 ? (
          <p className="text-xs text-muted-foreground">Create a dataset first.</p>
        ) : (
          <Select value={datasetId} onValueChange={setDatasetId}>
            <SelectTrigger>
              <SelectValue placeholder="Choose a dataset" />
            </SelectTrigger>
            <SelectContent>
              {datasets.map((dataset) => (
                <SelectItem key={dataset.id} value={dataset.id}>
                  {dataset.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      {datasetId ? (
        <Stack gap="sm">
          <div>
            <p className="text-sm font-medium text-foreground">Fill in other fields</p>
            <p className="text-xs text-muted-foreground">Picking an entry copies these over. They can still be changed.</p>
          </div>
          {autoFill.length > 0 ? (
            <Stack gap="sm">
              {autoFill.map((rule, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Select value={rule.from} onValueChange={(value) => update(index, { from: value })}>
                    <SelectTrigger className="flex-1" aria-label={`Dataset field to copy ${index + 1}`}>
                      <SelectValue placeholder="Dataset field" />
                    </SelectTrigger>
                    <SelectContent>
                      {sourceFields.map((source) => (
                        <SelectItem key={source.id} value={source.key}>
                          {source.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span aria-hidden className="text-muted-foreground">
                    →
                  </span>
                  <Select value={rule.to} onValueChange={(value) => update(index, { to: value })}>
                    <SelectTrigger className="flex-1" aria-label={`Field ${index + 1} to fill in`}>
                      <SelectValue placeholder="Field on this form" />
                    </SelectTrigger>
                    <SelectContent>
                      {targetFields.map((target) => (
                        <SelectItem key={target.id} value={target.key}>
                          {target.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <IconButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    label={`Stop filling in field ${index + 1}`}
                    onClick={() => setAutoFill(autoFill.filter((_, i) => i !== index))}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              ))}
            </Stack>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            disabled={targetFields.length === 0}
            onClick={() => setAutoFill([...autoFill, { from: "", to: "" }])}
          >
            Add field to fill in
          </Button>
          {targetFields.length === 0 ? (
            <p className="text-xs text-muted-foreground">Add other fields first.</p>
          ) : null}
        </Stack>
      ) : null}
    </Stack>
  );
}

function numberToInput(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}
