import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Button, cn, ErrorState, PersonAvatar } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import {
  api,
  type Bolo,
  type FieldDefinition,
  type LeoRecordSummary,
  type LeoRecordType,
  type License,
  type VehicleFlag
} from "../../lib/api";
import { formatDate } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { paths } from "../../lib/paths";
import { TextLink } from "../../components/section";
import { TrafficStopButton } from "../duty/traffic-stop-dialog";
import { BoloForm } from "../records/bolo-form-dialog";
import { getSelectOptions } from "../records/field-meta";
import { FieldValueDisplay } from "../records/field-value-display";
import { FormDialog } from "../records/form-dialog";
import { CivilianPresence, VehiclePresence } from "../records/in-game-badge";
import { IssueRecordDialog } from "../records/issue-record";
import { issuableTypes, recordTypes } from "../records/record-types";
import { LicenseStatus, recordStatusLabel, recordSummary, vehicleSummary } from "../records/shared";
import { useCad } from "../shell/cad-context";
import { rememberLookup, type LookupSubject } from "./use-lookup";

interface AnswerProps {
  subject: LookupSubject;
  onShow: (subject: LookupSubject) => void;
  onLeave?: () => void;
}

/** Everything an officer needs about one person or vehicle, with what is dangerous first. */
export function LookupAnswer(props: AnswerProps) {
  const { type, id, label } = props.subject;
  useEffect(() => rememberLookup({ type, id, label }), [type, id, label]);
  return type === "vehicle" ? <VehicleAnswer {...props} /> : <PersonAnswer {...props} />;
}

// --- a vehicle ------------------------------------------------------------------------

function VehicleAnswer({ subject, onShow, onLeave }: AnswerProps) {
  const access = useCad();
  const canOpenPeople = canUseModule(access, "civilians");
  const detail = useQuery({
    queryKey: ["cad", "vehicle", subject.id],
    queryFn: () => api.getVehicle(subject.id)
  });
  const owner = detail.data?.vehicle.character;
  const records = useRecordsAbout(owner?.id);

  if (!detail.data) return <NoAnswerYet query={detail} />;
  const { vehicle, fields, flags, bolos } = detail.data;
  const warrants = records.all.filter(isActiveWarrant);
  const person = { type: "person" as const, id: vehicle.character.id, label: vehicle.character.displayName };
  const ownerWanted = bolos.some((bolo) => bolo.type === "person");

  return (
    <Answer
      dangers={[
        ...bolos.map((bolo) => boloDanger(bolo, vehicle.id)),
        ...flags.filter((flag) => flag.active).map(flagDanger),
        ...stolenValues(fields, vehicle.values),
        ...warrants.map((record) => warrantDanger(record, records.fields.warrant, person.label))
      ]}
      facts={
        <>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="break-words font-sans text-[15px] font-semibold leading-5">
                {vehicleSummary(vehicle.values) ?? vehicle.plate}
              </h3>
              <VehiclePresence plate={vehicle.plate} />
            </div>
            <div className="min-w-0 text-right text-sm">
              {canOpenPeople ? (
                <TextLink className="text-right text-[15px] leading-5" onClick={() => onShow(person)}>
                  {person.label}
                </TextLink>
              ) : (
                <span className="text-[15px] font-semibold leading-5">{person.label}</span>
              )}
              {warrants.length > 0 || ownerWanted ? (
                <p className="text-destructive">{warrants.length > 0 ? "Active warrant" : "BOLO"}</p>
              ) : (
                <p className="text-muted-foreground">Owner</p>
              )}
            </div>
          </div>
          <Facts fields={fields.filter((field) => !NAME_KEYS.includes(field.key))} values={vehicle.values} />
        </>
      }
      records={<RecentRecords records={records} onLeave={onLeave} />}
      actions={
        <Actions
          person={person}
          vehicle={{ id: vehicle.id, plate: vehicle.plate }}
          to={paths.vehicle(vehicle.id)}
          onLeave={onLeave}
        />
      }
    />
  );
}

// --- a person -------------------------------------------------------------------------

function PersonAnswer({ subject, onShow, onLeave }: AnswerProps) {
  const access = useCad();
  const detail = useQuery({
    queryKey: ["cad", "civilian", subject.id],
    queryFn: () => api.getCivilian(subject.id)
  });
  const records = useRecordsAbout(subject.id);

  if (!detail.data) return <NoAnswerYet query={detail} />;
  const { character, fields, owner, vehicles, licenses, bolos } = detail.data;
  const canOpenVehicles = canUseModule(access, "vehicles");

  return (
    <Answer
      dangers={[
        ...bolos.map((bolo) => boloDanger(bolo, character.id)),
        ...records.all
          .filter(isActiveWarrant)
          .map((record) => warrantDanger(record, records.fields.warrant))
      ]}
      facts={
        <>
          <div className="flex items-center gap-3">
            <PersonAvatar size="lg" name={character.displayName} src={character.idPhotoUrl} />
            <div className="min-w-0 flex-1">
              <h3 className="break-words font-sans text-[15px] font-semibold leading-5">
                {character.displayName}
              </h3>
              <p className="truncate text-sm text-muted-foreground">Played by {owner.displayName}</p>
            </div>
            <CivilianPresence robloxUserId={owner.robloxUserId} />
          </div>
          <Facts fields={fields} values={character.values} />
          <Licenses licenses={licenses} />
          {vehicles.length > 0 ? (
            <Section title="Vehicles">
              <ul className="space-y-1">
                {vehicles.map((vehicle) => {
                  const wanted = bolos.some((bolo) => bolo.vehicleId === vehicle.id);
                  const open = () => onShow({ type: "vehicle", id: vehicle.id, label: vehicle.plate });
                  return (
                    <li key={vehicle.id} className="flex items-baseline gap-3">
                      {canOpenVehicles ? (
                        <TextLink onClick={open} className="text-callsign">
                          {vehicle.plate}
                        </TextLink>
                      ) : (
                        <span className="text-callsign">{vehicle.plate}</span>
                      )}
                      <span className="min-w-0 flex-1 truncate">{vehicleSummary(vehicle.values)}</span>
                      {wanted || vehicle.flagLabels.length > 0 ? (
                        <span className="font-semibold text-destructive">{wanted ? "BOLO" : vehicle.flagLabels.join(", ")}</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : null}
        </>
      }
      records={<RecentRecords records={records} onLeave={onLeave} />}
      actions={
        <Actions
          person={{ id: character.id, label: character.displayName }}
          to={paths.character(character.id)}
          onLeave={onLeave}
        />
      }
    />
  );
}

/** Valid ones in one quiet line; the rest say what's wrong with them. */
function Licenses({ licenses }: { licenses: License[] }) {
  const valid = licenses.filter((license) => license.status === "active");
  const unusual = licenses.filter((license) => license.status !== "active");
  return (
    <Section title="Licenses">
      {licenses.length === 0 ? <p className="text-muted-foreground">None.</p> : null}
      {unusual.map((license) => (
        <p key={license.id} className="flex items-center justify-between gap-3">
          {license.licenseTypeName}
          <LicenseStatus status={license.status} />
        </p>
      ))}
      {valid.length > 0 ? (
        <p>
          {valid.map((license) => license.licenseTypeName).join(", ")}
          <span className="text-muted-foreground"> valid</span>
        </p>
      ) : null}
    </Section>
  );
}

// --- what is dangerous ----------------------------------------------------------------

interface Danger {
  key: string;
  title: string;
  detail: string | null;
  to?: string;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const sentences = (...parts: (string | null | undefined)[]) =>
  parts
    .filter((part): part is string => Boolean(part))
    .map(sentence)
    .join(" ");

/** A BOLO also counts for what belongs to its subject, so then it says who it's on. */
function boloDanger(bolo: Bolo, lookedUpId: string): Danger {
  const onThis = bolo.vehicleId === lookedUpId || bolo.characterId === lookedUpId;
  const on = onThis ? "" : ` on ${bolo.subject.characterName ?? bolo.subject.vehiclePlate ?? "the owner"}`;
  return {
    key: bolo.id,
    title: `BOLO${on}: ${bolo.title}`,
    detail: sentences(bolo.description, bolo.reason, `Wanted since ${formatDate(bolo.createdAt)}`),
    to: paths.bolo(bolo.id)
  };
}

function flagDanger(flag: VehicleFlag): Danger {
  return {
    key: flag.id,
    title: flag.label.charAt(0).toUpperCase() + flag.label.slice(1),
    detail: sentences(flag.reason, `Flagged ${formatDate(flag.createdAt)}`)
  };
}

/** The starter vehicle form has "Reported stolen" among its registration statuses. */
function stolenValues(fields: FieldDefinition[], values: Record<string, unknown>): Danger[] {
  return fields
    .filter((field) => field.type === "select" && values[field.key] === "stolen")
    .map((field) => ({
      key: field.id,
      title: getSelectOptions(field.config).find((option) => option.value === "stolen")?.label ?? "Stolen",
      detail: null
    }));
}

const isActiveWarrant = (record: LeoRecordSummary) =>
  record.recordType === "warrant" && record.status === "active";

function warrantDanger(
  record: LeoRecordSummary,
  fields: FieldDefinition[] | undefined,
  name?: string
): Danger {
  const charge = recordSummary(fields ?? [], record.values);
  return {
    key: record.id,
    title: `Active warrant${name ? ` for ${name}` : ""}${charge ? `: ${charge}` : ""}`,
    detail: `Issued ${formatDate(record.occurredAt)}.`,
    to: paths.record("warrant", record.id)
  };
}

// --- records about them ---------------------------------------------------------------

type RecordFields = Partial<Record<LeoRecordType, FieldDefinition[]>>;

/** The citations, arrests and warrants this member may read, newest first. */
function useRecordsAbout(characterId: string | undefined) {
  const access = useCad();
  const types = Object.values(recordTypes).filter((config) => canUseModule(access, config.module));
  return useQueries({
    queries: types.map(({ type }) => ({
      queryKey: ["cad", "records", type, { characterId }],
      queryFn: () => api.listRecords(type, { characterId }),
      enabled: Boolean(characterId)
    })),
    combine: (queries) => {
      const fields: RecordFields = {};
      queries.forEach((query, index) => {
        fields[types[index].type] = query.data?.fields;
      });
      return {
        all: queries
          .flatMap((query) => query.data?.records ?? [])
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
        fields,
        readable: types.length > 0,
        pending: queries.some((query) => query.isPending),
        failed: queries.some((query) => query.isError)
      };
    }
  });
}

type RecordsAbout = ReturnType<typeof useRecordsAbout>;

const RECENT_RECORDS = 4;

function RecentRecords({ records, onLeave }: { records: RecordsAbout; onLeave?: () => void }) {
  if (!records.readable) return null;
  const more = records.all.length - RECENT_RECORDS;
  return (
    <Section title="Records">
      {records.failed ? (
        <p className="text-warning">Couldn't load all of their records.</p>
      ) : records.pending ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : records.all.length === 0 ? (
        <p className="text-muted-foreground">None.</p>
      ) : null}
      <ul className="space-y-1">
        {records.all.slice(0, RECENT_RECORDS).map((record) => (
          <li key={record.id} className="flex items-baseline gap-3">
            <Link
              to={paths.record(record.recordType, record.id)}
              onClick={onLeave}
              className="min-w-0 flex-1 truncate rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="font-semibold">{recordTypes[record.recordType].noun}</span>{" "}
              {recordSummary(records.fields[record.recordType] ?? [], record.values)}
            </Link>
            <span className={cn("shrink-0", isActiveWarrant(record) ? "text-destructive" : "text-muted-foreground")}>
              {record.status && record.status !== "issued" ? recordStatusLabel(record.status) : null}
            </span>
            <time dateTime={record.occurredAt} className="shrink-0 tabular-nums text-muted-foreground">
              {formatDate(record.occurredAt)}
            </time>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="text-muted-foreground">{more} more in the full record.</p> : null}
    </Section>
  );
}

// --- what can be done about them ------------------------------------------------------

const ISSUE: Record<LeoRecordType, string> = { citation: "Cite", arrest: "Arrest", warrant: "Warrant" };

function Actions({
  person,
  vehicle,
  to,
  onLeave
}: {
  person: { id: string; label: string };
  vehicle?: { id: string; plate: string };
  to: string;
  onLeave?: () => void;
}) {
  const access = useCad();
  const [form, setForm] = useState<LeoRecordType | "bolo" | null>(null);
  const close = () => setForm(null);
  const canBolo = access.capabilities.canManageBolos && access.modules.bolos;

  return (
    <div className="flex flex-wrap gap-2">
      {issuableTypes(access).map(({ type }) => (
        <Button
          key={type}
          size="sm"
          variant="secondary"
          onClick={() => setForm(type)}
        >
          {ISSUE[type]}
        </Button>
      ))}
      {canBolo ? (
        <Button size="sm" variant="secondary" onClick={() => setForm("bolo")}>
          BOLO
        </Button>
      ) : null}
      {vehicle ? <TrafficStopButton plate={vehicle.plate} /> : null}
      <Button asChild size="sm" variant="ghost">
        <Link to={to} onClick={onLeave}>
          Open record
        </Link>
      </Button>

      <FormDialog open={form === "bolo"} onClose={close} title="Put out BOLO">
        <BoloForm
          subject={
            vehicle
              ? { type: "vehicle", id: vehicle.id, plate: vehicle.plate }
              : { type: "person", id: person.id, displayName: person.label }
          }
          onSaved={close}
          onCancel={close}
        />
      </FormDialog>
      <IssueRecordDialog
        type={form === "bolo" ? null : form}
        character={{ id: person.id, displayName: person.label }}
        onClose={close}
      />
    </div>
  );
}

// --- layout ---------------------------------------------------------------------------

function Answer({
  dangers,
  facts,
  records,
  actions
}: {
  dangers: Danger[];
  facts: ReactNode;
  records: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="space-y-3.5 text-sm">
      {dangers.length > 0 ? (
        <div role="alert" className="space-y-2 rounded-md bg-destructive-solid/40 px-3.5 py-3">
          {dangers.map((danger) => (
            <div key={danger.key}>
              <p className="break-words text-[15px] font-bold leading-5">
                {danger.to ? (
                  <Link
                    to={danger.to}
                    className="rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {danger.title}
                  </Link>
                ) : (
                  danger.title
                )}
              </p>
              {danger.detail ? <p className="break-words">{danger.detail}</p> : null}
            </div>
          ))}
        </div>
      ) : null}
      {facts}
      {records}
      {actions}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h4 className="text-label">{title}</h4>
      {children}
    </section>
  );
}

const isFilled = (value: unknown) =>
  value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);

function Facts({ fields, values }: { fields: FieldDefinition[]; values: Record<string, unknown> }) {
  const filled = fields.filter((field) => field.type !== "image" && isFilled(values[field.key]));
  if (filled.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-0.5">
      {filled.map((field) => (
        <div key={field.id} className="flex min-w-0 max-w-full gap-1.5">
          <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
          <dd className="min-w-0 break-words">
            <FieldValueDisplay field={field} value={values[field.key]} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The starter vehicle fields its name already says. */
const NAME_KEYS = ["color", "make", "model", "year"];

function NoAnswerYet({
  query
}: {
  query: { isError: boolean; error: unknown; refetch: () => unknown };
}) {
  return query.isError ? (
    <ErrorState
      title="Couldn't look that up"
      description={errorMessage(query.error)}
      onRetry={() => void query.refetch()}
    />
  ) : (
    <p className="text-sm text-muted-foreground">Looking up…</p>
  );
}
