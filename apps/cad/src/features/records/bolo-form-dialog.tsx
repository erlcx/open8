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
  SegmentedControl,
  SegmentedControlItem,
  Textarea,
  useToast
} from "@openten8/ui";
import { Car, Contact } from "lucide-react";
import type { BoloType } from "@openten8/types";

import { api, type Bolo, type CivilianSummary, type VehicleSummary } from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { CharacterPicker, VehiclePicker } from "./pickers";

/** Format a date for a `datetime-local` input (local time, minute precision). */
function toLocalInput(value: string): string {
  const date = new Date(value);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

/** The BOLO create/edit form — plain content for a floating window, no modal. */
export function BoloForm({
  bolo,
  onSaved,
  onCancel
}: {
  /** Edit mode when set; otherwise creates a new BOLO. */
  bolo?: Bolo;
  onSaved: (bolo: Bolo) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(bolo);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [type, setType] = useState<BoloType>(bolo?.type ?? "person");
  const [character, setCharacter] = useState<CivilianSummary | null>(null);
  const [vehicle, setVehicle] = useState<VehicleSummary | null>(null);
  const [title, setTitle] = useState(bolo?.title ?? "");
  const [description, setDescription] = useState(bolo?.description ?? "");
  const [reason, setReason] = useState(bolo?.reason ?? "");
  const [expiresAt, setExpiresAt] = useState(bolo?.expiresAt ? toLocalInput(bolo.expiresAt) : "");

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
        characterId: type === "person" ? character?.id : undefined,
        vehicleId: type === "vehicle" ? vehicle?.id : undefined,
        title: title.trim(),
        description: description.trim() || null,
        reason: reason.trim() || null,
        expiresAt: expiresAtIso
      });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["cad", "bolos"] });
      void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
      if (isEdit) {
        queryClient.invalidateQueries({ queryKey: ["cad", "bolo", saved.id] });
      }
      toast({ title: isEdit ? "BOLO updated" : "BOLO created", variant: "success" });
      onSaved(saved);
    }
  });

  const subjectChosen = isEdit || (type === "person" ? character !== null : vehicle !== null);
  const canSubmit = title.trim().length > 0 && subjectChosen;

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
            <AlertTitle>Couldn't save BOLO</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        {!isEdit ? (
          <>
            <Field>
              <FieldLabel>Type</FieldLabel>
              <SegmentedControl value={type} onValueChange={(value) => value && setType(value as BoloType)}>
                <SegmentedControlItem value="person">Person</SegmentedControlItem>
                <SegmentedControlItem value="vehicle">Vehicle</SegmentedControlItem>
              </SegmentedControl>
            </Field>

            <Field required>
              <FieldLabel>{type === "person" ? "Subject" : "Vehicle"}</FieldLabel>
              {type === "person" ? (
                <CharacterPicker value={character} onChange={setCharacter} />
              ) : (
                <VehiclePicker value={vehicle} onChange={setVehicle} />
              )}
            </Field>
          </>
        ) : (
          // A BOLO's subject is fixed once it exists — but hiding it entirely
          // meant editing one never said who or what it was out on.
          <Field>
            <FieldLabel>{bolo!.type === "person" ? "Subject" : "Vehicle"}</FieldLabel>
            <p className="flex items-center gap-1.5 text-sm">
              {bolo!.type === "person" ? (
                <Contact aria-hidden className="size-4 text-muted-foreground" />
              ) : (
                <Car aria-hidden className="size-4 text-muted-foreground" />
              )}
              <span className={bolo!.type === "vehicle" ? "font-mono font-medium" : "font-medium"}>
                {bolo!.type === "person"
                  ? bolo!.subject.characterName ?? "Unknown person"
                  : bolo!.subject.vehiclePlate ?? "Unknown vehicle"}
              </span>
            </p>
          </Field>
        )}

        <Field required>
          <FieldLabel>Title</FieldLabel>
          <FieldControl>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Armed and dangerous"
              maxLength={120}
              autoFocus
              required
            />
          </FieldControl>
        </Field>

        <Field>
          <FieldLabel>Description</FieldLabel>
          <FieldControl>
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Last seen heading north on Route 1…"
              rows={3}
              maxLength={2000}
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
          <FieldLabel>Expires</FieldLabel>
          <FieldControl>
            <Input
              type="datetime-local"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
            />
          </FieldControl>
        </Field>
      </div>

      <PanelFooter className="justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={mutation.isPending} disabled={!canSubmit}>
          {isEdit ? "Save changes" : "Create BOLO"}
        </Button>
      </PanelFooter>
    </form>
  );
}
