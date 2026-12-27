import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Contact } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  PanelFooter,
  useToast
} from "@openten8/ui";

import {
  api,
  type CivilianSummary,
  type FieldDefinition,
  type LeoRecord,
  type LeoRecordType,
  type RecordCharacterRef
} from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { FieldValueForm } from "./field-value-form";
import { CharacterPicker } from "./pickers";

/** Format a date for a `datetime-local` input (local time, minute precision). */
function toLocalInput(value: string | Date): string {
  const date = new Date(value);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

/** The LEO-record create/edit form — plain content for a floating window, no modal. */
export function RecordForm({
  recordType,
  fields,
  record,
  lockedCharacter,
  noun,
  onSaved,
  onCancel
}: {
  recordType: LeoRecordType;
  fields: FieldDefinition[];
  /** Edit mode when set; otherwise creates a new record. Carries its subject
   *  when opened from a record detail, so editing can name who it's against. */
  record?: LeoRecord & { character?: RecordCharacterRef };
  /** Pre-scoped subject (e.g. created from a civilian profile) — hides the picker. */
  lockedCharacter?: { id: string; displayName: string };
  noun: string;
  onSaved: (record: LeoRecord) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(record);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [character, setCharacter] = useState<CivilianSummary | null>(null);
  const [occurredAt, setOccurredAt] = useState(toLocalInput(record?.occurredAt ?? new Date()));
  const [values, setValues] = useState<Record<string, unknown>>(record?.values ?? {});

  const characterId = lockedCharacter?.id ?? character?.id ?? null;

  const mutation = useMutation({
    mutationFn: async () => {
      const occurredAtIso = occurredAt ? new Date(occurredAt).toISOString() : undefined;
      if (isEdit && record) {
        return api.updateRecord(recordType, record.id, { occurredAt: occurredAtIso, values });
      }
      return api.createRecord(recordType, {
        characterId: characterId!,
        occurredAt: occurredAtIso,
        values
      });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["cad", "records", recordType] });
      void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
      queryClient.invalidateQueries({ queryKey: ["cad", "civilian"] });
      if (isEdit) {
        queryClient.invalidateQueries({ queryKey: ["cad", "record", recordType, saved.id] });
      }
      toast({ title: isEdit ? `${noun} updated` : `${noun} created`, variant: "success" });
      onSaved(saved);
    }
  });

  const canSubmit = isEdit || characterId !== null;

  return (
    <form
      className="flex h-full flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) mutation.mutate();
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save {noun.toLowerCase()}</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        {!isEdit && !lockedCharacter ? (
          <Field required>
            <FieldLabel>Subject</FieldLabel>
            <CharacterPicker value={character} onChange={setCharacter} />
          </Field>
        ) : null}
        {/* The subject can't be reassigned once a record exists, but editing a
            warrant that never says who it's against is worse than useless. */}
        {isEdit && record?.character ? (
          <Field>
            <FieldLabel>Subject</FieldLabel>
            <p className="flex items-center gap-1.5 text-sm">
              <Contact aria-hidden className="size-4 text-muted-foreground" />
              <span className="font-medium">{record.character.displayName}</span>
            </p>
          </Field>
        ) : null}
        {!isEdit && lockedCharacter ? (
          <p className="text-sm text-muted-foreground">Against {lockedCharacter.displayName}.</p>
        ) : null}

        <Field>
          <FieldLabel>Date / time</FieldLabel>
          <FieldControl>
            <Input
              type="datetime-local"
              value={occurredAt}
              onChange={(event) => setOccurredAt(event.target.value)}
            />
          </FieldControl>
        </Field>

        {/* Auto-fill on create only (e.g. a penal-code lookup seeds the fine). */}
        <FieldValueForm
          fields={fields}
          values={values}
          onChange={setValues}
          autoFill={!isEdit}
        />
      </div>

      <PanelFooter className="justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={mutation.isPending} disabled={!canSubmit}>
          {isEdit ? "Save changes" : `Create ${noun.toLowerCase()}`}
        </Button>
      </PanelFooter>
    </form>
  );
}
