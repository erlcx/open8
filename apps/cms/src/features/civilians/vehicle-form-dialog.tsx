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
} from "@openten8/ui";

import type { FieldDefinition, Vehicle } from "../../lib/api";
import { useCreateVehicle, useUpdateVehicle } from "../../lib/vehicles";
import { errorMessage } from "@openten8/api-client";
import { FieldValueForm, type FieldValues } from "../records/field-value-form";

interface VehicleFormDialogProps {
  characterId: string;
  fields: FieldDefinition[];
  /** When provided, edits this vehicle instead of registering one. */
  vehicle?: Vehicle;
  trigger?: React.ReactNode;
}

export function VehicleFormDialog({
  characterId,
  fields,
  vehicle,
  trigger
}: VehicleFormDialogProps) {
  const isEdit = Boolean(vehicle);
  const { toast } = useToast();
  const create = useCreateVehicle();
  const update = useUpdateVehicle(vehicle?.id ?? "");
  const mutation = isEdit ? update : create;

  const [open, setOpen] = useState(false);
  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [values, setValues] = useState<FieldValues>(vehicle?.values ?? {});

  function reset() {
    setPlate(vehicle?.plate ?? "");
    setValues(vehicle?.values ?? {});
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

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
            handleOpenChange(false);
          }
        }
      );
    } else {
      create.mutate(
        { characterId, plate: trimmedPlate, values },
        {
          onSuccess: () => {
            toast({ title: "Vehicle registered", variant: "success" });
            handleOpenChange(false);
          }
        }
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            Register vehicle
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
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
                onClick={() => handleOpenChange(false)}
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
      </DialogContent>
    </Dialog>
  );
}
