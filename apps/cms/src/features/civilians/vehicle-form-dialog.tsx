import { useState } from "react";
import { Plus } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  Stack,
  useToast
} from "@open8/ui";

import type { FieldDefinition, Vehicle } from "../../lib/api";
import { useCreateVehicle, useUpdateVehicle } from "../../lib/vehicles";
import { errorMessage } from "@open8/api-client";
import { FieldValueForm, type FieldValues } from "../records/field-value-form";

interface VehicleFormDialogProps {
  characterId: string;
  fields: FieldDefinition[];
  /** When provided, edits this vehicle instead of registering one. */
  vehicle?: Vehicle;
  trigger?: React.ReactNode;
}

export function VehicleFormDialog({ trigger, ...form }: VehicleFormDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            Register vehicle
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <VehicleForm {...form} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so every opening starts from the saved values. */
function VehicleForm({
  characterId,
  fields,
  vehicle,
  onClose
}: Omit<VehicleFormDialogProps, "trigger"> & { onClose: () => void }) {
  const isEdit = Boolean(vehicle);
  const { toast } = useToast();
  const create = useCreateVehicle();
  const update = useUpdateVehicle(vehicle?.id ?? "");
  const mutation = isEdit ? update : create;

  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [values, setValues] = useState<FieldValues>(vehicle?.values ?? {});

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedPlate = plate.trim();
    if (!trimmedPlate) return;

    if (isEdit && vehicle) {
      update.mutate(
        { plate: trimmedPlate, values },
        {
          onSuccess: () => {
            toast({ title: "Vehicle updated", variant: "success" });
            onClose();
          }
        }
      );
    } else {
      create.mutate(
        { characterId, plate: trimmedPlate, values },
        {
          onSuccess: () => {
            toast({ title: "Vehicle registered", variant: "success" });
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
          <DialogTitle>{isEdit ? "Edit vehicle" : "Register a vehicle"}</DialogTitle>
          <DialogDescription>Registered to this character.</DialogDescription>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save vehicle</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <Field required>
          <FieldLabel>Plate</FieldLabel>
          <FieldControl>
            <Input
              value={plate}
              onChange={(event) => setPlate(event.target.value)}
              placeholder="ABC123"
              maxLength={16}
              required
            />
          </FieldControl>
        </Field>

        <FieldValueForm fields={fields} values={values} onChange={setValues} />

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
            {isEdit ? "Save changes" : "Register vehicle"}
          </Button>
        </DialogFooter>
      </Stack>
    </form>
  );
}
