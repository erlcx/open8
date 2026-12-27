import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlItem,
  Textarea
} from "@open8/ui";
import type { BoloType } from "@open8/types";

import { api, type Bolo, type CivilianSummary, type VehicleSummary } from "../../lib/api";
import { toDateTimeInput } from "../../lib/dates";
import { invalidateBolos } from "../../lib/query";
import { DialogForm } from "./form-dialog";
import { CharacterPicker, VehiclePicker } from "./pickers";
import { boloSubject } from "./shared";

/** Put out or edit a BOLO. Goes inside a `FormDialog`. */
export function BoloForm({
  bolo,
  subject,
  onSaved,
  onCancel
}: {
  /** Edit mode when set; otherwise creates a new BOLO. */
  bolo?: Bolo;
  /** The person or vehicle a new one is about, when that is already known. */
  subject?:
    | { type: "person"; id: string; displayName: string }
    | { type: "vehicle"; id: string; plate: string };
  onSaved: (bolo: Bolo) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(bolo);
  const queryClient = useQueryClient();

  const [type, setType] = useState<BoloType>(bolo?.type ?? subject?.type ?? "person");
  const [character, setCharacter] = useState<CivilianSummary | null>(null);
  const [vehicle, setVehicle] = useState<VehicleSummary | null>(null);
  const [title, setTitle] = useState(bolo?.title ?? "");
  const [description, setDescription] = useState(bolo?.description ?? "");
  const [reason, setReason] = useState(bolo?.reason ?? "");
  const [expiresAt, setExpiresAt] = useState(bolo?.expiresAt ? toDateTimeInput(bolo.expiresAt) : "");

  const mutation = useMutation({
    mutationFn: async () => {
      const expiresAtIso = expiresAt ? new Date(expiresAt).toISOString() : null;
      if (isEdit && bolo) {
        return api.updateBolo(bolo.id, {
          title: title.trim(),
          description: description.trim() || null,
          reason: reason.trim() || null,
          expiresAt: expiresAtIso
        });
      }
      return api.createBolo({
        type,
        ...(type === "person"
          ? { characterId: subject?.id ?? character?.id }
          : { vehicleId: subject?.id ?? vehicle?.id }),
        title: title.trim(),
        description: description.trim() || null,
        reason: reason.trim() || null,
        expiresAt: expiresAtIso
      });
    },
    onSuccess: (saved) => {
      invalidateBolos(queryClient);
      onSaved(saved);
    }
  });

  const subjectChosen =
    isEdit || Boolean(subject) || (type === "person" ? character !== null : vehicle !== null);
  const canSubmit = title.trim().length > 0 && subjectChosen;

  const about = bolo
    ? boloSubject(bolo)
    : subject && (subject.type === "person" ? subject.displayName : subject.plate);

  return (
    <DialogForm
      submitLabel={isEdit ? "Save changes" : "Put out BOLO"}
      canSubmit={canSubmit}
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={() => mutation.mutate()}
      onCancel={onCancel}
    >
      {about ? (
        <Field>
          <FieldLabel>{type === "person" ? "Character" : "Vehicle"}</FieldLabel>
          <p className={type === "vehicle" ? "text-callsign" : "font-semibold"}>{about}</p>
        </Field>
      ) : (
        <>
          <SegmentedControl
            aria-label="What it's about"
            value={type}
            onValueChange={(value) => value && setType(value as BoloType)}
          >
            <SegmentedControlItem value="person">Character</SegmentedControlItem>
            <SegmentedControlItem value="vehicle">Vehicle</SegmentedControlItem>
          </SegmentedControl>
          <Field required>
            <FieldLabel>{type === "person" ? "Character" : "Vehicle"}</FieldLabel>
            {type === "person" ? (
              <CharacterPicker value={character} onChange={setCharacter} />
            ) : (
              <VehiclePicker value={vehicle} onChange={setVehicle} />
            )}
          </Field>
        </>
      )}

      <Field required>
        <FieldLabel>Warning</FieldLabel>
        <FieldControl>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Driver armed"
            maxLength={120}
            autoFocus
            required
          />
        </FieldControl>
      </Field>

      <Field>
        <FieldLabel>Reason</FieldLabel>
        <FieldControl>
          <Input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Fled a traffic stop"
            maxLength={500}
          />
        </FieldControl>
      </Field>

      <Field>
        <FieldLabel>Details</FieldLabel>
        <FieldControl>
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Do not approach alone. Last seen heading north on Highway 2."
            rows={3}
            maxLength={2000}
          />
        </FieldControl>
      </Field>

      <Field>
        <FieldLabel>Ends</FieldLabel>
        <FieldControl>
          <Input
            type="datetime-local"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
          />
        </FieldControl>
        <FieldDescription>Leave empty to keep it out until someone calls it off.</FieldDescription>
      </Field>
    </DialogForm>
  );
}
