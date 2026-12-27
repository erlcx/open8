import { Pencil, Trash2 } from "lucide-react";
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
import { columnFields, FieldCells, FieldHeads, FieldLine } from "./custom-fields";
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
  const columns = columnFields(fields, vehicles, 5);
  const register = <VehicleFormDialog characterId={characterId} fields={fields} />;

  return (
    <Stack gap="md">
      {canEdit && vehicles.length > 0 ? <div className="flex justify-end">{register}</div> : null}

      {vehicles.length === 0 ? (
        <EmptyState title="No vehicles registered" action={canEdit ? register : undefined} />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plate</TableHead>
                <FieldHeads columns={columns} />
                {canEdit ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {vehicles.map((vehicle) => (
                <VehicleRow
                  key={vehicle.id}
                  vehicle={vehicle}
                  characterId={characterId}
                  fields={fields}
                  columns={columns}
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
  columns: FieldDefinition[];
  canEdit: boolean;
}

function VehicleRow({ vehicle, characterId, fields, columns, canEdit }: VehicleRowProps) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const remove = useDeleteVehicle(vehicle.id);

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: "Vehicle removed", variant: "success" });
  }

  return (
    <TableRow>
      <TableCell>
        <span className="text-callsign">{vehicle.plate}</span>
        <FieldLine columns={columns} values={vehicle.values} />
      </TableCell>
      <FieldCells columns={columns} values={vehicle.values} />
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
                  description: "It stops showing up in plate searches.",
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
