import { useState } from "react";
import type { FieldType } from "@open8/types";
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
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { FieldDefinition } from "../../lib/api";
import { useCreateField, useUpdateField, type FieldScopeRef } from "../../lib/field-schema";
import { toConfig, toDraft, type ConfigDraft } from "./field-config";
import { FIELD_NOUNS, FIELD_TYPES, type FieldNoun } from "./field-meta";
import { MainSettings, MoreSettings, SwitchRow, hasMoreSettings } from "./field-type-settings";

interface FieldFormDialogProps {
  scope: FieldScopeRef;
  /** Every field of the same form. Picking from a list can fill in the others. */
  existingFields: FieldDefinition[];
  /** When provided, edits this field instead of creating one. */
  field?: FieldDefinition;
  trigger?: React.ReactNode;
  /** What these are called here. Applications call them questions; see {@link FIELD_NOUNS}. */
  noun?: FieldNoun;
}

export function FieldFormDialog({ trigger, ...form }: FieldFormDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? <Button>{FIELD_NOUNS[form.noun ?? "field"].add}</Button>}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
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
  const { toast } = useToast();
  const create = useCreateField(scope);
  const update = useUpdateField(scope);
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  const [label, setLabel] = useState(field?.label ?? "");
  const [type, setType] = useState<FieldType>(field?.type ?? "text");
  const [required, setRequired] = useState(field?.required ?? false);
  const [helpText, setHelpText] = useState(field?.helpText ?? "");
  const [draft, setDraft] = useState(() => toDraft(field));
  const [labelMissing, setLabelMissing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const edit = (change: Partial<ConfigDraft>) => setDraft((current) => ({ ...current, ...change }));
  const settings = { type, draft, edit };

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const name = label.trim();
    const result = toConfig(type, draft);
    setLabelMissing(!name);
    setProblem("problem" in result ? result.problem : null);
    if (!name || "problem" in result) return;

    const input = { label: name, required, helpText: helpText.trim() || null, config: result.config };
    const onSuccess = () => {
      toast({ title: field ? `${words.one} saved` : `Added ${name}`, variant: "success" });
      onClose();
    };
    if (field) update.mutate({ fieldId: field.id, input }, { onSuccess });
    else create.mutate({ ...input, type }, { onSuccess });
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        <DialogHeader>
          <DialogTitle>{field ? words.edit : words.add}</DialogTitle>
        </DialogHeader>

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>{`Couldn't save the ${words.one.toLowerCase()}`}</AlertTitle>
            <AlertDescription>{errorMessage(error)}</AlertDescription>
          </Alert>
        ) : null}

        <Field required error={labelMissing ? words.missing : undefined}>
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
          <FieldLabel>Answer</FieldLabel>
          <Select value={type} onValueChange={(value) => setType(value as FieldType)} disabled={Boolean(field)}>
            <SelectTrigger>
              <SelectValue>{FIELD_TYPES[type].label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FIELD_TYPES).map(([value, { label, example }]) => (
                <SelectItem key={value} value={value}>
                  {label}
                  <span className="ml-2 text-muted-foreground">{example}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {field ? (
            <FieldDescription>
              This can't be changed later. Delete the {words.one.toLowerCase()} and add a new one instead.
            </FieldDescription>
          ) : null}
        </Field>

        <MainSettings {...settings} />
        <SwitchRow label="Has to be filled in" checked={required} onChange={setRequired} />

        <details className="group text-sm">
          <summary className="w-fit cursor-pointer rounded-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Advanced
          </summary>
          <div className="mt-3 flex flex-col gap-4">
            <Field>
              <FieldLabel>Hint under the box</FieldLabel>
              <FieldControl>
                <Input
                  value={helpText}
                  onChange={(event) => setHelpText(event.target.value)}
                  maxLength={500}
                  placeholder="As it appears on their driver's license"
                />
              </FieldControl>
            </Field>
            {hasMoreSettings(type) ? (
              <MoreSettings {...settings} others={existingFields.filter(({ id }) => id !== field?.id)} />
            ) : null}
            {field ? (
              <p className="text-[13px] text-muted-foreground">
                Saved as <code className="text-foreground">{field.key}</code>, also after you rename it.
              </p>
            ) : null}
          </div>
        </details>

        {problem ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {problem}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {field ? "Save changes" : words.add}
          </Button>
        </DialogFooter>
      </Stack>
    </form>
  );
}
