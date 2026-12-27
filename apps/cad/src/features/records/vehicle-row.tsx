import type { CharacterVehicle, FieldDefinition } from "../../lib/api";
import { canUseModule } from "../../lib/modules";
import { paths } from "../../lib/paths";
import { useCad } from "../shell/cad-context";
import { VehiclePresence } from "./in-game-badge";
import { RecordRow } from "./record-list";
import { DangerBadge, vehicleSummary } from "./shared";

/** A vehicle in a list: its plate, what to look for, and what's wrong with it. */
export function VehicleRow({
  vehicle,
  fields,
  owner,
  hasBolo
}: {
  vehicle: CharacterVehicle;
  fields: FieldDefinition[];
  /** Left out on the owner's own page. */
  owner?: string;
  hasBolo: boolean;
}) {
  const access = useCad();
  const looks = vehicleSummary(vehicle.values, fields);
  return (
    <RecordRow
      to={canUseModule(access, "vehicles") ? paths.vehicle(vehicle.id) : null}
      lead={<span className="w-20 shrink-0 text-[15px] text-callsign sm:w-24">{vehicle.plate}</span>}
      title={looks || owner || "Vehicle"}
      detail={looks ? owner : null}
    >
      <VehiclePresence plate={vehicle.plate} />
      {hasBolo || vehicle.flagLabels.length > 0 ? (
        <span className="flex flex-wrap justify-end gap-1">
          {hasBolo ? <DangerBadge>BOLO</DangerBadge> : null}
          {vehicle.flagLabels.map((label) => (
            <DangerBadge key={label}>{label}</DangerBadge>
          ))}
        </span>
      ) : null}
    </RecordRow>
  );
}
