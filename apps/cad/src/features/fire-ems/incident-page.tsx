import { useState, type ChangeEvent, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import {
  Button,
  DepartmentPlate,
  Field,
  FieldControl,
  FieldLabel,
  IconButton,
  Input,
  Textarea,
  useToast,
  type ConfirmDialogState
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { ActivityFeed } from "../../components/activity-feed";
import { SectionEmpty } from "../../components/section";
import { useConfirm } from "../../components/use-confirm";
import { api, type IncidentDetail, type PatientNote } from "../../lib/api";
import { formatDateTime } from "../../lib/dates";
import { placeLabel } from "../dispatch/shared";
import { DialogForm, FormDialog } from "../records/form-dialog";
import { CallLink, CharacterLink } from "../records/links";
import { DetailLayout, DetailSection, RecordDetail } from "../records/record-detail";
import { useCad } from "../shell/cad-context";
import { IncidentForm } from "./incident-form-dialog";
import { Draft, IncidentType } from "./shared";

const LIST = "/records/fire-reports";

export function IncidentPage() {
  const { id = "" } = useParams();
  const query = useQuery({ queryKey: ["cad", "incident", id], queryFn: () => api.getIncident(id) });
  return (
    <RecordDetail list={{ path: LIST, label: "Fire and EMS reports" }} query={query} noun="report">
      {(detail, back) => <Incident detail={detail} back={back} />}
    </RecordDetail>
  );
}

function useRefreshIncident(incidentId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["cad", "incident", incidentId] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "incidents"] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
  };
}

function Incident({ detail, back }: { detail: IncidentDetail; back: ReactNode }) {
  const { incident, department, call } = detail;
  const access = useCad();
  const canManage = access.capabilities.canManageFireEms;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const refresh = useRefreshIncident(incident.id);
  const [open, setOpen] = useState<"edit" | "patient" | "entry" | null>(null);
  const close = () => setOpen(null);
  const place = placeLabel(incident);

  const file = useMutation({
    mutationFn: () => api.fileIncident(incident.id),
    onSuccess: refresh,
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const remove = () =>
    confirm({
      title: `Delete report #${incident.incidentNumber}?`,
      description: "Its patients and rescue log are deleted too. This can't be undone.",
      confirmLabel: "Delete report",
      destructive: true,
      onConfirm: async () => {
        await api.deleteIncident(incident.id);
        navigate(LIST, { replace: true });
        queryClient.removeQueries({ queryKey: ["cad", "incident", incident.id] });
        void queryClient.invalidateQueries({ queryKey: ["cad", "incidents"] });
      }
    });

  return (
    <>
      <DetailLayout
        back={back}
        title={
          <>
            {incident.title}{" "}
            <span className="font-sans text-base font-normal text-muted-foreground">#{incident.incidentNumber}</span>
          </>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <IncidentType type={incident.type} />
            {department ? <DepartmentPlate department={department} /> : null}
            {incident.status === "draft" ? <Draft /> : null}
          </span>
        }
        actions={
          canManage ? (
            <>
              <Button variant="ghost" onClick={remove}>
                Delete report
              </Button>
              <Button variant="outline" onClick={() => setOpen("edit")}>
                Edit
              </Button>
              {incident.status === "draft" ? (
                <Button onClick={() => file.mutate()} loading={file.isPending}>
                  File report
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        <div className="max-w-3xl space-y-3 text-sm">
          <p>
            {place ? <span className="font-semibold">{place}. </span> : null}
            {formatDateTime(incident.occurredAt)}
            {incident.authorName ? `, written by ${incident.authorName}` : ""}
            {incident.filedAt ? `, filed ${formatDateTime(incident.filedAt)}` : ""}.
          </p>
          {call ? (
            <p>
              From <CallLink callNumber={call.callNumber}>call #{call.callNumber}</CallLink>, {call.type}
            </p>
          ) : null}
          {incident.narrative ? (
            <p className="whitespace-pre-wrap break-words leading-6">{incident.narrative}</p>
          ) : (
            <SectionEmpty>Nothing written about what happened yet.</SectionEmpty>
          )}
        </div>

        {detail.patientCareNotesEnabled ? (
          <DetailSection
            title="Patients"
            actions={
              canManage ? (
                <Button size="sm" variant="outline" onClick={() => setOpen("patient")}>
                  Add patient
                </Button>
              ) : null
            }
          >
            {detail.patientNotes.length === 0 ? (
              <SectionEmpty>No patients.</SectionEmpty>
            ) : (
              <ul className="divide-y divide-border">
                {detail.patientNotes.map((note) => (
                  <Entry
                    key={note.id}
                    by={note.authorName}
                    at={note.createdAt}
                    onDelete={
                      canManage
                        ? () =>
                            confirm(
                              deletion("patient", "Their vitals and care notes go with it.", async () => {
                                await api.removePatientNote(incident.id, note.id);
                                refresh();
                              })
                            )
                        : undefined
                    }
                    deleteLabel="Delete this patient"
                  >
                    <Patient note={note} />
                  </Entry>
                ))}
              </ul>
            )}
          </DetailSection>
        ) : null}

        <DetailSection
          title="Rescue log"
          actions={
            canManage ? (
              <Button size="sm" variant="outline" onClick={() => setOpen("entry")}>
                Add entry
              </Button>
            ) : null
          }
        >
          {detail.rescueLogs.length === 0 ? (
            <SectionEmpty>Nothing logged yet.</SectionEmpty>
          ) : (
            <ul className="divide-y divide-border">
              {detail.rescueLogs.map((entry) => (
                <Entry
                  key={entry.id}
                  by={entry.authorName}
                  at={entry.occurredAt}
                  onDelete={
                    canManage
                      ? () =>
                          confirm(
                            deletion("entry", "", async () => {
                              await api.removeRescueLog(incident.id, entry.id);
                              refresh();
                            })
                          )
                      : undefined
                  }
                  deleteLabel="Delete this entry"
                >
                  <p className="whitespace-pre-wrap break-words">{entry.description}</p>
                  {entry.outcome ? <p className="break-words text-muted-foreground">{entry.outcome}</p> : null}
                </Entry>
              ))}
            </ul>
          )}
        </DetailSection>

        <ActivityFeed objectType="cad_incident_report" objectId={incident.id} canView />
      </DetailLayout>

      <FormDialog open={open === "edit"} onClose={close} title={`Edit report #${incident.incidentNumber}`}>
        <IncidentForm
          access={access}
          incident={incident}
          department={department}
          onSaved={() => {
            refresh();
            close();
          }}
          onCancel={close}
        />
      </FormDialog>
      <FormDialog open={open === "patient"} onClose={close} title="Add patient">
        <PatientForm incidentId={incident.id} onDone={close} />
      </FormDialog>
      <FormDialog open={open === "entry"} onClose={close} title="Add entry">
        <RescueForm incidentId={incident.id} onDone={close} />
      </FormDialog>
      {confirmDialog}
    </>
  );
}

function deletion(what: string, alsoGone: string, onConfirm: () => Promise<void>): ConfirmDialogState {
  return {
    title: `Delete this ${what}?`,
    description: `${alsoGone} This can't be undone.`.trim(),
    confirmLabel: `Delete ${what}`,
    destructive: true,
    onConfirm
  };
}

/** Something written on the report, and who by. */
function Entry({
  by,
  at,
  onDelete,
  deleteLabel,
  children
}: {
  by: string | null;
  at: string;
  onDelete?: () => void;
  deleteLabel: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 py-3 text-sm first:pt-0">
      <div className="min-w-0 flex-1 space-y-1 [&>*]:max-w-3xl">
        {children}
        <p className="text-[13px] text-muted-foreground">{[by, formatDateTime(at)].filter(Boolean).join(", ")}</p>
      </div>
      {onDelete ? (
        <IconButton size="sm" variant="ghost" label={deleteLabel} onClick={onDelete}>
          <Trash2 />
        </IconButton>
      ) : null}
    </li>
  );
}

const vitalNames = [
  { key: "bp", label: "Blood pressure", example: "120/80" },
  { key: "hr", label: "Heart rate", example: "88" },
  { key: "rr", label: "Breaths a minute", example: "16" },
  { key: "spo2", label: "Oxygen", example: "97%" }
] as const;

function Patient({ note }: { note: PatientNote }) {
  const vitals = vitalNames.filter(({ key }) => note.vitals?.[key]);
  return (
    <>
      <p className="font-semibold">
        {note.patientCharacterId && note.patientCharacterName ? (
          <CharacterLink id={note.patientCharacterId} name={note.patientCharacterName} />
        ) : (
          note.patientName ?? "Unnamed patient"
        )}
        {note.chiefComplaint ? `, ${note.chiefComplaint}` : ""}
      </p>
      <p className="whitespace-pre-wrap break-words">{note.narrative}</p>
      {vitals.length > 0 ? (
        <p className="flex flex-wrap gap-x-4 tabular-nums">
          {vitals.map(({ key, label }) => (
            <span key={key}>
              <span className="text-muted-foreground">{label}</span> {note.vitals![key]}
            </span>
          ))}
        </p>
      ) : null}
      {note.transport ? <p className="break-words">{note.transport}</p> : null}
    </>
  );
}

function PatientForm({ incidentId, onDone }: { incidentId: string; onDone: () => void }) {
  const [patientName, setPatientName] = useState("");
  const [complaint, setComplaint] = useState("");
  const [narrative, setNarrative] = useState("");
  const [transport, setTransport] = useState("");
  const [vitals, setVitals] = useState({ bp: "", hr: "", rr: "", spo2: "" });
  const refresh = useRefreshIncident(incidentId);

  const mutation = useMutation({
    mutationFn: () => {
      const taken = Object.fromEntries(
        Object.entries(vitals)
          .map(([key, value]) => [key, value.trim()])
          .filter(([, value]) => value)
      );
      return api.addPatientNote(incidentId, {
        patientName: patientName.trim() || null,
        chiefComplaint: complaint.trim() || null,
        vitals: Object.keys(taken).length > 0 ? taken : null,
        transport: transport.trim() || null,
        narrative: narrative.trim()
      });
    },
    onSuccess: () => {
      refresh();
      onDone();
    }
  });

  return (
    <DialogForm
      submitLabel="Add patient"
      canSubmit={narrative.trim().length > 0}
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={() => mutation.mutate()}
      onCancel={onDone}
    >
      <Field>
        <FieldLabel>Name</FieldLabel>
        <FieldControl>
          <Input
            value={patientName}
            onChange={(event) => setPatientName(event.target.value)}
            placeholder="Maria Alvarez"
            maxLength={120}
            autoFocus
          />
        </FieldControl>
      </Field>
      <Field>
        <FieldLabel>What's wrong</FieldLabel>
        <FieldControl>
          <Input
            value={complaint}
            onChange={(event) => setComplaint(event.target.value)}
            placeholder="Chest pain"
            maxLength={200}
          />
        </FieldControl>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        {vitalNames.map(({ key, label, example }) => (
          <Field key={key}>
            <FieldLabel>{label}</FieldLabel>
            <FieldControl>
              <Input
                value={vitals[key]}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setVitals((current) => ({ ...current, [key]: event.target.value }))
                }
                placeholder={example}
                maxLength={40}
              />
            </FieldControl>
          </Field>
        ))}
      </div>
      <Field required>
        <FieldLabel>Care given</FieldLabel>
        <FieldControl>
          <Textarea
            value={narrative}
            onChange={(event) => setNarrative(event.target.value)}
            placeholder="Alert, chest pain for 20 minutes, given oxygen"
            rows={3}
            maxLength={5000}
            required
          />
        </FieldControl>
      </Field>
      <Field>
        <FieldLabel>Transport</FieldLabel>
        <FieldControl>
          <Input
            value={transport}
            onChange={(event) => setTransport(event.target.value)}
            placeholder="Taken to Liberty General"
            maxLength={200}
          />
        </FieldControl>
      </Field>
    </DialogForm>
  );
}

function RescueForm({ incidentId, onDone }: { incidentId: string; onDone: () => void }) {
  const [description, setDescription] = useState("");
  const [outcome, setOutcome] = useState("");
  const refresh = useRefreshIncident(incidentId);

  const mutation = useMutation({
    mutationFn: () =>
      api.addRescueLog(incidentId, { description: description.trim(), outcome: outcome.trim() || null }),
    onSuccess: () => {
      refresh();
      onDone();
    }
  });

  return (
    <DialogForm
      submitLabel="Add entry"
      canSubmit={description.trim().length > 0}
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={() => mutation.mutate()}
      onCancel={onDone}
    >
      <Field required>
        <FieldLabel>What was done</FieldLabel>
        <FieldControl>
          <Input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Cut the driver out of the car"
            maxLength={2000}
            autoFocus
            required
          />
        </FieldControl>
      </Field>
      <Field>
        <FieldLabel>Outcome</FieldLabel>
        <FieldControl>
          <Input
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
            placeholder="Taken to hospital, stable"
            maxLength={500}
          />
        </FieldControl>
      </Field>
    </DialogForm>
  );
}
