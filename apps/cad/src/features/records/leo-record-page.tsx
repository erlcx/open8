import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@open8/ui";

import { ActivityFeed } from "../../components/activity-feed";
import { SectionEmpty } from "../../components/section";
import { useConfirm } from "../../components/use-confirm";
import { api, type LeoRecordDetail, type LeoRecordType } from "../../lib/api";
import { formatDateTime } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { useCad } from "../shell/cad-context";
import { PersonDanger } from "./danger";
import { FieldGrid } from "./field-grid";
import { FormDialog } from "./form-dialog";
import { CivilianPresence } from "./in-game-badge";
import { CharacterLink } from "./links";
import { PersonRecordRow } from "./person-record-row";
import { DetailLayout, DetailSection, RecordDetail } from "./record-detail";
import { RecordForm } from "./record-form-dialog";
import { Rows } from "./record-list";
import { recordTypes } from "./record-types";
import { DangerNotice, recordStatusLabel, RecordSummary } from "./shared";
import { VehicleRow } from "./vehicle-row";

const byline = { citation: "Issued", warrant: "Issued", arrest: "Logged" };

/** One citation, warrant or arrest, with what else is known about the person. */
export function LeoRecordPage({ type }: { type: LeoRecordType }) {
  const { id = "" } = useParams();
  const { plural, noun } = recordTypes[type];
  const query = useQuery({
    queryKey: ["cad", "record", type, id],
    queryFn: () => api.getRecord(type, id)
  });
  return (
    <RecordDetail list={{ path: `/records/${type}s`, label: plural }} query={query} noun={noun.toLowerCase()}>
      {(detail, back) => <Detail type={type} detail={detail} back={back} />}
    </RecordDetail>
  );
}

function Detail({ type, detail, back }: { type: LeoRecordType; detail: LeoRecordDetail; back: ReactNode }) {
  const { record, fields, owner } = detail;
  const { character, status } = record;
  const config = recordTypes[type];
  const access = useCad();
  const canManage = config.canManage(access.capabilities);
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [editing, setEditing] = useState(false);
  const close = () => setEditing(false);

  const profile = useQuery({
    queryKey: ["cad", "civilian", character.id],
    queryFn: () => api.getCivilian(character.id),
    enabled: canUseModule(access, "civilians")
  }).data;

  const isActiveWarrant = type === "warrant" && status === "active";
  const others = profile?.records.filter(({ id }) => id !== record.id) ?? [];

  const change = ({ to, label, done }: { to: string; label: string; done: string }) =>
    confirm({
      title: `${label}?`,
      description: `It stays on ${character.displayName}'s record as ${done}. You can't change it back.`,
      confirmLabel: label,
      destructive: to === "voided",
      onConfirm: async () => {
        await api.setRecordStatus(type, record.id, to);
        for (const key of ["record", "records", "civilian", "civilians", "vehicle", "activity", "history"]) {
          void queryClient.invalidateQueries({ queryKey: ["cad", key] });
        }
      }
    });

  return (
    <>
      <DetailLayout
        back={back}
        title={type === "arrest" ? `Arrest of ${character.displayName}` : `${config.noun} for ${character.displayName}`}
        description={
          <>
            {byline[type]} {formatDateTime(record.occurredAt)}
            {record.issuedByName ? ` by ${record.issuedByName}` : ""}
            {status && !isActiveWarrant ? `. ${recordStatusLabel(status)}` : ""}
          </>
        }
        actions={
          canManage ? (
            <>
              <Button variant="outline" onClick={() => setEditing(true)}>
                Edit
              </Button>
              {(config.transitions[status ?? ""] ?? []).map((transition) => (
                <Button key={transition.to} variant="outline" onClick={() => change(transition)}>
                  {transition.label}
                </Button>
              ))}
            </>
          ) : null
        }
        danger={
          <>
            {isActiveWarrant ? (
              <DangerNotice title="Active warrant">
                <p className="whitespace-pre-wrap">
                  <RecordSummary fields={fields} values={record.values} />
                </p>
              </DangerNotice>
            ) : null}
            {profile ? <PersonDanger profile={profile} exceptRecordId={record.id} /> : null}
          </>
        }
      >
        <div className="space-y-4">
          <p className="flex flex-wrap items-center gap-x-4 text-sm">
            <span>
              <CharacterLink id={character.id} name={character.displayName} />
              <span className="text-muted-foreground">, played by {owner.displayName}</span>
            </span>
            <CivilianPresence robloxUserId={owner.robloxUserId} />
          </p>
          <FieldGrid fields={fields} values={record.values} />
        </div>

        {profile ? (
          <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
            <DetailSection title="Other records">
              {others.length === 0 ? (
                <SectionEmpty>Nothing else on record.</SectionEmpty>
              ) : (
                <Rows>
                  {others.map((other) => (
                    <li key={other.id}>
                      <PersonRecordRow record={other} fields={profile.recordFields[other.recordType]} />
                    </li>
                  ))}
                </Rows>
              )}
            </DetailSection>
            <DetailSection title="Vehicles">
              {profile.vehicles.length === 0 ? (
                <SectionEmpty>No vehicles.</SectionEmpty>
              ) : (
                <Rows>
                  {profile.vehicles.map((vehicle) => (
                    <li key={vehicle.id}>
                      <VehicleRow
                        vehicle={vehicle}
                        fields={profile.vehicleFields}
                        hasBolo={profile.bolos.some((bolo) => bolo.vehicleId === vehicle.id)}
                      />
                    </li>
                  ))}
                </Rows>
              )}
            </DetailSection>
          </div>
        ) : null}

        <ActivityFeed objectType={type} objectId={record.id} canView />
      </DetailLayout>

      <FormDialog open={editing} onClose={close} title={`Edit ${config.noun.toLowerCase()}`}>
        <RecordForm recordType={type} fields={fields} record={record} onSaved={close} onCancel={close} />
      </FormDialog>
      {confirmDialog}
    </>
  );
}
