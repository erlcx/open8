import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button, PersonAvatar } from "@open8/ui";

import { ActivityFeed } from "../../components/activity-feed";
import { SectionEmpty } from "../../components/section";
import { api, type CivilianProfile, type LeoRecordType } from "../../lib/api";
import { formatDate } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { useCad } from "../shell/cad-context";
import { BoloForm } from "./bolo-form-dialog";
import { CivilianForm } from "./civilian-form-dialog";
import { PersonDanger } from "./danger";
import { FieldGrid } from "./field-grid";
import { FormDialog } from "./form-dialog";
import { CivilianPresence } from "./in-game-badge";
import { IssueRecordDialog } from "./issue-record";
import { DetailLayout, DetailSection, RecordDetail } from "./record-detail";
import { Rows } from "./record-list";
import { PersonRecordRow } from "./person-record-row";
import { issuableTypes } from "./record-types";
import { LicenseStatus, memberStatusLabel } from "./shared";
import { VehicleForm } from "./vehicle-form-dialog";
import { VehicleRow } from "./vehicle-row";

export function CharacterPage() {
  const { id = "" } = useParams();
  const query = useQuery({ queryKey: ["cad", "civilian", id], queryFn: () => api.getCivilian(id) });
  return (
    <RecordDetail list={{ path: "/records/characters", label: "Characters" }} query={query} noun="character">
      {(profile, back) => <Character profile={profile} back={back} />}
    </RecordDetail>
  );
}

type Open = "edit" | "vehicle" | "bolo" | null;

function Character({ profile, back }: { profile: CivilianProfile; back: ReactNode }) {
  const access = useCad();
  const { capabilities } = access;
  const { character, owner, vehicles, licenses, records, bolos } = profile;
  const subject = { id: character.id, displayName: character.displayName };
  const [open, setOpen] = useState<Open>(null);
  const [issuing, setIssuing] = useState<LeoRecordType | null>(null);
  const close = () => setOpen(null);

  const canRegister = capabilities.canManageVehicles && canUseModule(access, "vehicles");
  const issuable = issuableTypes(access);

  return (
    <>
      <DetailLayout
        back={back}
        icon={<PersonAvatar size="xl" name={character.displayName} src={character.idPhotoUrl} />}
        title={character.displayName}
        description={
          <span className="flex flex-wrap items-center gap-x-4">
            <span>
              Played by {owner.displayName}
              {owner.status === "active" ? "" : ` (${memberStatusLabel(owner.status).toLowerCase()})`}
            </span>
            <CivilianPresence robloxUserId={owner.robloxUserId} />
          </span>
        }
        actions={
          <>
            {capabilities.canManageCivilians ? (
              <Button variant="outline" onClick={() => setOpen("edit")}>
                Edit
              </Button>
            ) : null}
            {capabilities.canManageBolos && canUseModule(access, "bolos") ? (
              <Button variant="outline" onClick={() => setOpen("bolo")}>
                Put out BOLO
              </Button>
            ) : null}
          </>
        }
        danger={<PersonDanger profile={profile} />}
      >
        <FieldGrid fields={profile.fields} values={character.values} />

        <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
          <DetailSection
            title="Records"
            actions={issuable.map((config) => (
              <Button key={config.type} size="sm" variant="outline" onClick={() => setIssuing(config.type)}>
                {config.issueLabel}
              </Button>
            ))}
          >
            {records.length === 0 ? (
              <SectionEmpty>Nothing on record.</SectionEmpty>
            ) : (
              <Rows>
                {records.map((record) => (
                  <li key={record.id}>
                    <PersonRecordRow record={record} fields={profile.recordFields[record.recordType]} />
                  </li>
                ))}
              </Rows>
            )}
          </DetailSection>

          <div className="space-y-8">
            <DetailSection
              title="Vehicles"
              actions={
                canRegister ? (
                  <Button size="sm" variant="outline" onClick={() => setOpen("vehicle")}>
                    Register vehicle
                  </Button>
                ) : null
              }
            >
              {vehicles.length === 0 ? (
                <SectionEmpty>No vehicles.</SectionEmpty>
              ) : (
                <Rows>
                  {vehicles.map((vehicle) => (
                    <li key={vehicle.id}>
                      <VehicleRow
                        vehicle={vehicle}
                        fields={profile.vehicleFields}
                        hasBolo={bolos.some((bolo) => bolo.vehicleId === vehicle.id)}
                      />
                    </li>
                  ))}
                </Rows>
              )}
            </DetailSection>

            <DetailSection title="Licenses">
              {licenses.length === 0 ? (
                <SectionEmpty>No licenses.</SectionEmpty>
              ) : (
                <ul>
                  {licenses.map((license) => (
                    <li key={license.id} className="flex min-h-9 items-center gap-3 text-sm">
                      <span className="min-w-0 flex-1 break-words">{license.licenseTypeName}</span>
                      {license.expiresAt && license.status === "active" ? (
                        <span className="text-muted-foreground">Valid until {formatDate(license.expiresAt)}</span>
                      ) : (
                        <LicenseStatus status={license.status} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </DetailSection>
          </div>
        </div>

        <ActivityFeed objectType="character" objectId={character.id} canView />
      </DetailLayout>

      <IssueRecordDialog type={issuing} character={subject} onClose={() => setIssuing(null)} />
      <FormDialog open={open === "edit"} onClose={close} title={`Edit ${character.displayName}`}>
        <CivilianForm fields={profile.fields} character={character} onSaved={close} onCancel={close} />
      </FormDialog>
      <FormDialog open={open === "vehicle"} onClose={close} title="Register vehicle">
        <VehicleForm fields={profile.vehicleFields} lockedCharacter={subject} onSaved={close} onCancel={close} />
      </FormDialog>
      <FormDialog open={open === "bolo"} onClose={close} title="Put out BOLO">
        <BoloForm subject={{ type: "person", ...subject }} onSaved={close} onCancel={close} />
      </FormDialog>
    </>
  );
}
