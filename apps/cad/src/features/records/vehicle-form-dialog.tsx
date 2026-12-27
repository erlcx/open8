import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Field, FieldControl, FieldLabel, Input } from "@open8/ui";

import { api, type CivilianSummary, type FieldDefinition, type Vehicle } from "../../lib/api";
import { DialogForm } from "./form-dialog";
import { FieldValueForm } from "./field-value-form";
import { CharacterPicker } from "./pickers";

/** Register or edit a vehicle. Goes inside a `FormDialog`. */
export function VehicleForm({
  fields,
  vehicle,
  lockedCharacter,
  onSaved,
  onCancel
}: {
  fields: FieldDefinition[];
  /** Edit mode when set; otherwise registers a new vehicle. */
  vehicle?: Vehicle;
  /** Pre-scoped owner (e.g. registering from the owner's page) — hides the picker. */
  lockedCharacter?: { id: string; displayName: string };
  onSaved: (vehicle: Vehicle) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(vehicle);
  const queryClient = useQueryClient();

  const [character, setCharacter] = useState<CivilianSummary | null>(null);
  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [values, setValues] = useState<Record<string, unknown>>(vehicle?.values ?? {});

  const characterId = lockedCharacter?.id ?? character?.id ?? null;

  const mutation = useMutation({
    mutationFn: async () => {
      // The field renders uppercase, so the value has to *be* uppercase —
      // otherwise a plate shown as ABC123 is stored (and searched) as abc123.
      const trimmedPlate = plate.trim().toUpperCase();
      if (isEdit && vehicle) {
        return api.updateVehicle(vehicle.id, { plate: trimmedPlate, values });
      }
      return api.createVehicle({ characterId: characterId!, plate: trimmedPlate, values });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["cad", "vehicles"] });
      void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
      queryClient.invalidateQueries({ queryKey: ["cad", "civilian"] });
      if (isEdit) {
        queryClient.invalidateQueries({ queryKey: ["cad", "vehicle", saved.id] });
      }
      onSaved(saved);
    }
  });

  const canSubmit = plate.trim().length > 0 && (isEdit || characterId !== null);

  return (
    <DialogForm
      submitLabel={isEdit ? "Save changes" : "Register vehicle"}
      canSubmit={canSubmit}
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={() => mutation.mutate()}
      onCancel={onCancel}
    >
      {isEdit ? null : lockedCharacter ? (
        <p className="text-sm text-muted-foreground">Owned by {lockedCharacter.displayName}.</p>
      ) : (
        <Field required>
          <FieldLabel>Owner</FieldLabel>
          <CharacterPicker value={character} onChange={setCharacter} />
        </Field>
      )}

      <Field required>
        <FieldLabel>Plate</FieldLabel>
        <FieldControl>
          <Input
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            placeholder="XFL809"
            maxLength={16}
            className="uppercase placeholder:normal-case"
            autoFocus
            required
          />
        </FieldControl>
      </Field>

      <FieldValueForm fields={fields} values={values} onChange={setValues} />
    </DialogForm>
  );
}
