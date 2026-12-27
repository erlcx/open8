import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Field, FieldControl, FieldLabel, Input } from "@open8/ui";

import {
  api,
  type CivilianSummary,
  type FieldDefinition,
  type LeoRecord,
  type LeoRecordType,
  type RecordCharacterRef
} from "../../lib/api";
import { toDateTimeInput } from "../../lib/dates";
import { DialogForm } from "./form-dialog";
import { FieldValueForm } from "./field-value-form";
import { CharacterPicker } from "./pickers";
import { recordTypes } from "./record-types";

/** Write or edit a citation, warrant or arrest. Goes inside a `FormDialog`. */
export function RecordForm({
  recordType,
  fields,
  record,
  lockedCharacter,
  onSaved,
  onCancel
}: {
  recordType: LeoRecordType;
  fields: FieldDefinition[];
  /** Edit mode when set, with who it's about; otherwise a new record. */
  record?: LeoRecord & { character?: RecordCharacterRef };
  /** Who it is about, when that is already known. */
  lockedCharacter?: { id: string; displayName: string };
  onSaved: (record: LeoRecord) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(record);
  const queryClient = useQueryClient();

  const [character, setCharacter] = useState<CivilianSummary | null>(null);
  const [occurredAt, setOccurredAt] = useState(toDateTimeInput(record?.occurredAt ?? new Date()));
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
      onSaved(saved);
    }
  });

  const canSubmit = isEdit || characterId !== null;

  const about = record?.character ?? lockedCharacter;

  return (
    <DialogForm
      submitLabel={isEdit ? "Save changes" : recordTypes[recordType].issueLabel}
      canSubmit={canSubmit}
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={() => mutation.mutate()}
      onCancel={onCancel}
    >
      {about ? (
        <Field>
          <FieldLabel>Character</FieldLabel>
          <p className="font-semibold">{about.displayName}</p>
        </Field>
      ) : isEdit ? null : (
        <Field required>
          <FieldLabel>Character</FieldLabel>
          <CharacterPicker value={character} onChange={setCharacter} />
        </Field>
      )}

      {/* Choosing an offense fills in the charge and fine, on a new record only. */}
      <FieldValueForm fields={fields} values={values} onChange={setValues} autoFill={!isEdit} />

      <Field>
        <FieldLabel>Date and time</FieldLabel>
        <FieldControl>
          <Input
            type="datetime-local"
            value={occurredAt}
            onChange={(event) => setOccurredAt(event.target.value)}
          />
        </FieldControl>
      </Field>
    </DialogForm>
  );
}
