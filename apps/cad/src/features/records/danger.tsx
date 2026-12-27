import type { Bolo, CivilianProfile } from "../../lib/api";
import { formatDate } from "../../lib/dates";
import { paths } from "../../lib/paths";
import { useLiveState } from "../live/live-state";
import { boloSubject, DangerNotice, RecordSummary } from "./shared";

/** The BOLOs out on a record, at the top of it: nobody should miss one. */
export function BoloNotices({ bolos, subjectId }: { bolos: Bolo[]; subjectId: string }) {
  return bolos.map((bolo) => {
    // On a car's page, a BOLO may be about its owner instead.
    const other = bolo.characterId !== subjectId && bolo.vehicleId !== subjectId ? boloSubject(bolo) : null;
    return (
      <DangerNotice key={bolo.id} title={`BOLO. ${bolo.title}`} to={paths.bolo(bolo.id)}>
        <p>{[other, bolo.reason].filter(Boolean).join(". ")}</p>
        {bolo.description ? <p className="whitespace-pre-wrap">{bolo.description}</p> : null}
      </DangerNotice>
    );
  });
}

/** What an officer needs to know before walking up to someone. */
export function PersonDanger({
  profile,
  exceptRecordId
}: {
  profile: CivilianProfile;
  /** The record whose page this is. */
  exceptRecordId?: string;
}) {
  const { state, status } = useLiveState();
  const { robloxUserId } = profile.owner;
  const wanted =
    status === "live" && robloxUserId
      ? state?.players.find((player) => player.robloxId === robloxUserId)?.wantedLevel ?? 0
      : 0;
  const warrants = profile.records.filter(
    ({ id, recordType, status }) => recordType === "warrant" && status === "active" && id !== exceptRecordId
  );

  return (
    <>
      <BoloNotices bolos={profile.bolos} subjectId={profile.character.id} />
      {warrants.map((warrant) => (
        <DangerNotice key={warrant.id} title="Active warrant" to={paths.record("warrant", warrant.id)}>
          <p className="whitespace-pre-wrap">
            <RecordSummary fields={profile.recordFields.warrant} values={warrant.values} />
          </p>
          <p>Issued {formatDate(warrant.occurredAt)}</p>
        </DangerNotice>
      ))}
      {wanted > 0 ? <DangerNotice title={`Wanted level ${wanted} in the game`} /> : null}
    </>
  );
}
