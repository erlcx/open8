import { Car, Pencil, Trash2 } from "lucide-react";
import {
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast
} from "@open8/ui";

import type { FieldDefinition, Vehicle } from "../../lib/api";
import { useDeleteVehicle, useVehicles } from "../../lib/vehicles";
import { errorMessage } from "@open8/api-client";
import { useConfirm } from "../../lib/use-confirm";
import { customFieldSummary } from "./custom-fields";
import { VehicleFormDialog } from "./vehicle-form-dialog";

interface CharacterVehiclesTabProps {
  characterId: string;
  canEdit: boolean;
}

export function CharacterVehiclesTab({ characterId, canEdit }: CharacterVehiclesTabProps) {
  const query = useVehicles(characterId);
  const fields = query.data?.fields ?? [];

  if (query.isPending) {
    return <LoadingState label="Loading vehicles…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const vehicles = query.data.vehicles;

  return (
    <Stack gap="md">
      {canEdit ? (
        <div className="flex justify-end">
          <VehicleFormDialog characterId={characterId} fields={fields} />
        </div>
      ) : null}

      {vehicles.length === 0 ? (
        <EmptyState
          icon={<Car aria-hidden />}
          title="No vehicles registered"
          description={
            canEdit
              ? "Register a vehicle to this character."
              : "This character has no registered vehicles."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plate</TableHead>
                <TableHead>Details</TableHead>
                {canEdit ? <TableHead className="w-px text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {vehicles.map((vehicle) => (
                <VehicleRow
                  key={vehicle.id}
                  vehicle={vehicle}
                  characterId={characterId}
                  fields={fields}
                  canEdit={canEdit}
                />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

interface VehicleRowProps {
  vehicle: Vehicle;
  characterId: string;
  fields: FieldDefinition[];
  canEdit: boolean;
}

function VehicleRow({ vehicle, characterId, fields, canEdit }: VehicleRowProps) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const remove = useDeleteVehicle(vehicle.id);
  const summary = customFieldSummary(fields, vehicle.values);

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: "Vehicle removed", variant: "success" });
  }

  return (
    <TableRow>
      <TableCell className="font-mono font-medium text-foreground">{vehicle.plate}</TableCell>
      <TableCell className="max-w-md">
        <span className="block truncate text-sm text-muted-foreground">{summary || "—"}</span>
      </TableCell>
      {canEdit ? (
        <TableCell>
          <div className="flex items-center justify-end gap-1">
            <VehicleFormDialog
              characterId={characterId}
              fields={fields}
              vehicle={vehicle}
              trigger={
                <IconButton size="sm" variant="ghost" label={`Edit ${vehicle.plate}`}>
                  <Pencil />
                </IconButton>
              }
            />
            <IconButton
              size="sm"
              variant="ghost"
              label={`Remove ${vehicle.plate}`}
              onClick={() =>
                confirm({
                  title: `Remove ${vehicle.plate}?`,
                  description: "This removes the vehicle from this character.",
                  confirmLabel: "Remove vehicle",
                  destructive: true,
                  onConfirm: handleDelete
                })
              }
            >
              <Trash2 />
            </IconButton>
          </div>
          {dialog}
        </TableCell>
      ) : null}
    </TableRow>
  );
}
