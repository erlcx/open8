import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
} from "@open8/ui";

import { api, type CivilianSummary, type FieldDefinition, type Vehicle } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { FieldValueForm } from "./field-value-form";
import { CharacterPicker } from "./pickers";

/**
 * The vehicle register/edit form — plain content for a floating window (the CAD
 * popup model), no modal.
 */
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
  /** Pre-scoped owner (e.g. registering from a civilian profile) — hides the picker. */
  lockedCharacter?: { id: string; displayName: string };
  onSaved: (vehicle: Vehicle) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(vehicle);
  const { toast } = useToast();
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
      toast({ title: isEdit ? "Vehicle updated" : "Vehicle registered", variant: "success" });
      onSaved(saved);
    }
  });

  const canSubmit = plate.trim().length > 0 && (isEdit || characterId !== null);

  return (
    <form
      className="flex h-full flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) mutation.mutate();
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 pb-4 pt-1">
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save vehicle</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        {!isEdit && !lockedCharacter ? (
          <Field required>
            <FieldLabel>Owner</FieldLabel>
            <CharacterPicker value={character} onChange={setCharacter} />
          </Field>
        ) : null}
        {lockedCharacter ? (
          <p className="text-sm text-muted-foreground">Registering to {lockedCharacter.displayName}.</p>
        ) : null}

        <Field required>
          <FieldLabel>Plate</FieldLabel>
          <FieldControl>
            <Input
              value={plate}
              onChange={(event) => setPlate(event.target.value)}
              placeholder="ABC-123"
              maxLength={16}
              className="uppercase"
              autoFocus
              required
            />
          </FieldControl>
        </Field>

        <FieldValueForm fields={fields} values={values} onChange={setValues} />
      </div>

      <PanelFooter className="justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={mutation.isPending} disabled={!canSubmit}>
          {isEdit ? "Save changes" : "Register vehicle"}
        </Button>
      </PanelFooter>
    </form>
  );
}
