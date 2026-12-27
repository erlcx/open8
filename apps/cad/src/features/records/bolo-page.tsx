import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, DescriptionItem, DescriptionList, PersonAvatar } from "@open8/ui";

import { ActivityFeed } from "../../components/activity-feed";
import { useConfirm } from "../../components/use-confirm";
import { api, type Bolo } from "../../lib/api";
import { formatDateTime } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { invalidateBolos } from "../../lib/query";
import { useCad } from "../shell/cad-context";
import { BoloForm } from "./bolo-form-dialog";
import { FieldGrid } from "./field-grid";
import { FormDialog } from "./form-dialog";
import { CivilianPresence, VehiclePresence } from "./in-game-badge";
import { CharacterLink, VehicleLink } from "./links";
import { DetailLayout, DetailSection, RecordDetail } from "./record-detail";
import { boloSubject, DangerNotice, vehicleSummary } from "./shared";

export function BoloPage() {
  const { id = "" } = useParams();
  const query = useQuery({ queryKey: ["cad", "bolo", id], queryFn: () => api.getBolo(id) });
  return (
    <RecordDetail list={{ path: "/records/bolos", label: "BOLOs" }} query={query} noun="BOLO">
      {(bolo, back) => <BoloDetail bolo={bolo} back={back} />}
    </RecordDetail>
  );
}

function BoloDetail({ bolo, back }: { bolo: Bolo; back: ReactNode }) {
  const { capabilities } = useCad();
  const canManage = capabilities.canManageBolos;
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [editing, setEditing] = useState(false);
  const isOut = bolo.active && !bolo.expired;

  const callOff = () =>
    confirm({
      title: "Call off this BOLO?",
      description: "Officers stop seeing it on this person or vehicle. It stays in the history.",
      confirmLabel: "Call off BOLO",
      destructive: true,
      onConfirm: async () => {
        await api.deactivateBolo(bolo.id);
        invalidateBolos(queryClient);
      }
    });

  const warning = (
    <>
      {bolo.reason ? <p>{bolo.reason}</p> : null}
      {bolo.description ? <p className="whitespace-pre-wrap break-words">{bolo.description}</p> : null}
    </>
  );

  return (
    <>
      <DetailLayout
        back={back}
        title={bolo.title}
        description={isOut ? null : bolo.active ? "Expired" : "Called off"}
        actions={
          canManage ? (
            <>
              <Button variant="outline" onClick={() => setEditing(true)}>
                Edit
              </Button>
              {bolo.active ? (
                <Button variant="outline" onClick={callOff}>
                  Call off BOLO
                </Button>
              ) : null}
            </>
          ) : null
        }
        danger={isOut ? <DangerNotice title={`Look out for ${boloSubject(bolo)}`}>{warning}</DangerNotice> : null}
      >
        {isOut || !(bolo.reason || bolo.description) ? null : <div className="space-y-1 text-sm">{warning}</div>}

        <Subject bolo={bolo} />

        <DescriptionList columns={2}>
          <DescriptionItem term="Put out">{formatDateTime(bolo.createdAt)}</DescriptionItem>
          {bolo.deactivatedAt ? (
            <DescriptionItem term="Called off">{formatDateTime(bolo.deactivatedAt)}</DescriptionItem>
          ) : (
            <DescriptionItem term={bolo.expired ? "Ended" : "Ends"}>
              {bolo.expiresAt ? formatDateTime(bolo.expiresAt) : "When someone calls it off"}
            </DescriptionItem>
          )}
        </DescriptionList>

        <ActivityFeed objectType="cad_bolo" objectId={bolo.id} canView />
      </DetailLayout>

      <FormDialog open={editing} onClose={() => setEditing(false)} title="Edit BOLO">
        <BoloForm bolo={bolo} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />
      </FormDialog>
      {confirmDialog}
    </>
  );
}

/** Who or what to look for, with everything known about them. */
function Subject({ bolo }: { bolo: Bolo }) {
  const access = useCad();
  const { characterId, vehicleId } = bolo;
  const { ownerRobloxUserId, vehiclePlate } = bolo.subject;
  const person = useQuery({
    queryKey: ["cad", "civilian", characterId],
    queryFn: () => api.getCivilian(characterId!),
    enabled: characterId !== null && canUseModule(access, "civilians")
  }).data;
  const car = useQuery({
    queryKey: ["cad", "vehicle", vehicleId],
    queryFn: () => api.getVehicle(vehicleId!),
    enabled: vehicleId !== null && canUseModule(access, "vehicles")
  }).data;

  return (
    <DetailSection title={bolo.type === "person" ? "Character" : "Vehicle"}>
      <div className="mb-4 flex items-center gap-3 text-sm">
        {person ? <PersonAvatar name={person.character.displayName} src={person.character.idPhotoUrl} /> : null}
        <p className="min-w-0 break-words">
          {characterId ? (
            <CharacterLink id={characterId} name={boloSubject(bolo)} />
          ) : vehicleId ? (
            <VehicleLink id={vehicleId} plate={boloSubject(bolo)} />
          ) : (
            boloSubject(bolo)
          )}
          {car ? (
            <>
              {" "}
              {vehicleSummary(car.vehicle.values, car.fields)}. Owned by{" "}
              <CharacterLink id={car.vehicle.character.id} name={car.vehicle.character.displayName} />
            </>
          ) : null}
        </p>
        {bolo.type === "person" ? (
          <CivilianPresence robloxUserId={ownerRobloxUserId} />
        ) : vehiclePlate ? (
          <VehiclePresence plate={vehiclePlate} />
        ) : null}
      </div>
      {person ? <FieldGrid fields={person.fields} values={person.character.values} /> : null}
      {car ? <FieldGrid fields={car.fields} values={car.vehicle.values} /> : null}
    </DetailSection>
  );
}
