import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, X } from "lucide-react";
import { isTextFormat, textFormats, type FieldType } from "@open8/types";
import {
  Button,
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
  Switch
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api, type AutoFillRule, type FieldDefinition } from "../../lib/api";
import { useDatasets } from "../../lib/datasets";
import { newOption, type ConfigDraft } from "./field-config";
import { currencySymbol } from "./field-value-display";

interface SettingsProps {
  type: FieldType;
  draft: ConfigDraft;
  edit: (change: Partial<ConfigDraft>) => void;
}

/** Radix Select has no empty-string value, so "any text" needs a stand-in. */
const ANY_FORMAT = "__any__";

/** What a type can't do without: the choices of a choice, the list of a list. */
export function MainSettings({ type, draft, edit }: SettingsProps) {
  switch (type) {
    case "text":
      return (
        <SwitchRow
          label="Room for several lines"
          checked={draft.multiline}
          onChange={(multiline) => edit({ multiline })}
        />
      );
    case "date":
      return (
        <SwitchRow
          label="Ask for the time too"
          checked={draft.includeTime}
          onChange={(includeTime) => edit({ includeTime })}
        />
      );
    case "select":
      return <Choices draft={draft} edit={edit} />;
    case "lookup":
      return <ListPicker draft={draft} edit={edit} />;
    default:
      return null;
  }
}

export const hasMoreSettings = (type: FieldType) =>
  type === "text" || type === "number" || type === "money" || type === "lookup";

/** What most fields leave alone. */
export function MoreSettings({
  type,
  draft,
  edit,
  others
}: SettingsProps & {
  /** The other fields of the same form, for a list to fill in. */
  others: FieldDefinition[];
}) {
  switch (type) {
    case "text":
      return (
        <>
          <Field>
            <FieldLabel>What it has to look like</FieldLabel>
            <Select
              value={draft.format || ANY_FORMAT}
              onValueChange={(value) => edit({ format: value === ANY_FORMAT ? "" : value })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FORMAT}>Any text</SelectItem>
                {Object.entries(textFormats).map(([key, { label }]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isTextFormat(draft.format) ? (
              <FieldDescription>{textFormats[draft.format].hint}</FieldDescription>
            ) : null}
          </Field>
          <NumberField
            label="Most letters allowed"
            value={draft.maxLength}
            onChange={(maxLength) => edit({ maxLength })}
            placeholder="200"
            min={1}
          />
        </>
      );
    case "number":
      return (
        <>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Smallest" value={draft.min} onChange={(min) => edit({ min })} placeholder="0" />
            <NumberField label="Largest" value={draft.max} onChange={(max) => edit({ max })} placeholder="100" />
          </div>
          <SwitchRow
            label="Whole numbers only"
            checked={draft.integer}
            onChange={(integer) => edit({ integer })}
          />
        </>
      );
    case "money":
      return <CurrencyField value={draft.currency} onChange={(currency) => edit({ currency })} />;
    case "lookup":
      return <AutoFill draft={draft} edit={edit} others={others} />;
    default:
      return null;
  }
}

export function SwitchRow({
  label,
  checked,
  onChange
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 text-sm font-medium">
      {label}
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  min?: number;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <FieldControl>
        <Input type="number" value={value} onChange={(event) => onChange(event.target.value)} {...input} />
      </FieldControl>
    </Field>
  );
}

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "BRL", "MXN", "PLN", "SEK"];

function CurrencyField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const names = new Intl.DisplayNames("en-US", { type: "currency" });
  const codes = CURRENCIES.includes(value) ? CURRENCIES : [value, ...CURRENCIES];
  return (
    <Field>
      <FieldLabel>Currency</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {codes.map((code) => (
            <SelectItem key={code} value={code}>
              {names.of(code)} ({currencySymbol(code)})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function Choices({ draft: { options, multiple }, edit }: Omit<SettingsProps, "type">) {
  const rename = (index: number, label: string) =>
    edit({ options: options.map((option, at) => (at === index ? { ...option, label } : option)) });

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">Choices</legend>
        {options.map((option, index) => (
          <div key={index} className="flex items-center gap-1">
            <Input
              value={option.label}
              onChange={(event) => rename(index, event.target.value)}
              placeholder={["Valid", "Suspended"][index] ?? "Expired"}
              aria-label={`Choice ${index + 1}`}
            />
            <IconButton
              size="sm"
              label={`Remove choice ${index + 1}`}
              disabled={options.length === 1}
              onClick={() => edit({ options: options.filter((_, at) => at !== index) })}
            >
              <X aria-hidden />
            </IconButton>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => edit({ options: [...options, newOption()] })}
        >
          Add choice
        </Button>
      </fieldset>
      <SwitchRow
        label="Allow more than one"
        checked={multiple}
        onChange={(checked) => edit({ multiple: checked })}
      />
    </>
  );
}

function ListPicker({ draft, edit }: Omit<SettingsProps, "type">) {
  const lists = useDatasets();
  return (
    <Field>
      <FieldLabel>List</FieldLabel>
      <Select
        value={draft.datasetId}
        onValueChange={(datasetId) => edit({ datasetId, autoFill: [] })}
        disabled={!lists.data?.length}
      >
        <SelectTrigger>
          <SelectValue placeholder={lists.isPending ? "Loading lists…" : "Choose a list"} />
        </SelectTrigger>
        <SelectContent>
          {lists.data?.map((list) => (
            <SelectItem key={list.id} value={list.id}>
              {list.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {lists.isError ? (
        <p className="text-xs text-destructive">Couldn't load the lists. {errorMessage(lists.error)}</p>
      ) : lists.data?.length === 0 ? (
        <FieldDescription>There are no lists yet. Make one under Penal code and lists.</FieldDescription>
      ) : null}
    </Field>
  );
}

/** Copying an entry's values into the rest of the form, like the fine of an offense. */
function AutoFill({
  draft: { datasetId, autoFill },
  edit,
  others
}: Omit<SettingsProps, "type"> & { others: FieldDefinition[] }) {
  const list = useQuery({
    queryKey: ["community", "datasets", "detail", datasetId],
    queryFn: () => api.getDataset(datasetId),
    enabled: Boolean(datasetId)
  });
  const change = (index: number, patch: Partial<AutoFillRule>) =>
    edit({ autoFill: autoFill.map((rule, at) => (at === index ? { ...rule, ...patch } : rule)) });

  if (!datasetId) return null;
  if (list.isError) {
    return <p className="text-sm text-destructive">Couldn't load the list. {errorMessage(list.error)}</p>;
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">Fill in other fields</legend>
      <p className="text-[13px] text-muted-foreground">
        {others.length === 0
          ? "Add the other fields of this form first."
          : "Picking an entry copies these over. People can still change them."}
      </p>
      {autoFill.map((rule, index) => (
        <div key={index} className="flex items-center gap-2">
          <FieldSelect
            label={`Copy from ${index + 1}`}
            placeholder="From the list"
            fields={list.data?.fields ?? []}
            value={rule.from}
            onChange={(from) => change(index, { from })}
          />
          <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <FieldSelect
            label={`Copy to ${index + 1}`}
            placeholder="To this form"
            fields={others}
            value={rule.to}
            onChange={(to) => change(index, { to })}
          />
          <IconButton
            size="sm"
            label={`Stop copying ${index + 1}`}
            onClick={() => edit({ autoFill: autoFill.filter((_, at) => at !== index) })}
          >
            <X aria-hidden />
          </IconButton>
        </div>
      ))}
      {others.length > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => edit({ autoFill: [...autoFill, { from: "", to: "" }] })}
        >
          Add field to fill in
        </Button>
      ) : null}
    </fieldset>
  );
}

function FieldSelect({
  label,
  placeholder,
  fields,
  value,
  onChange
}: {
  label: string;
  placeholder: string;
  fields: FieldDefinition[];
  value: string;
  onChange: (key: string) => void;
}): ReactNode {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="min-w-0 flex-1" aria-label={label}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {fields.map((field) => (
          <SelectItem key={field.id} value={field.key}>
            {field.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
