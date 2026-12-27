import { useMemo, useState, type ChangeEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  DepartmentPlate,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  IconButton,
  Input,
  LoadingState,
  PanelToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";

import { api, type IncidentDetail } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { useIncidentTypes } from "../../lib/cad-options";
import { openCallDetail } from "../dispatch/calls-surface";
import { openCivilian } from "../records/civilians-surface";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { formatDateTime } from "../../lib/dates";
import { placeLabel } from "../dispatch/shared";
import {
  DetailHeader,
  PanelEmpty,
  PanelRow,
  RowList,
  SectionEmpty,
  SectionHeading,
  TextLink
} from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useWorkspace } from "../workspace/workspace-context";
import { useDebounced } from "../../lib/use-debounced";
import { IncidentForm } from "./incident-form-dialog";
import { IncidentType } from "./shared";

const ALL_TYPES = "__all__";

/**
 * The Fire/EMS incident-report panel. Fire/EMS units and calls reuse the
 * shared dispatch surfaces (registered under the fire_ems module in the Fire/EMS
 * layout); this panel is the genuinely-new Fire/EMS artifact: incident reports with
 * patient care notes (when the community enables them) and rescue logs. Managing
 * needs `cad.fire_ems.manage`; reading also allows `cad.records.read`.
 */
export function IncidentsSurface({ access }: SurfaceProps) {
  const ws = useWorkspace();
  const canManage = access.capabilities.canManageFireEms;

  const openIncident = (incidentId: string, incidentNumber?: number) =>
    ws.openFloat({
      dedupeKey: `incident:${incidentId}`,
      title: incidentNumber ? `Incident #${incidentNumber}` : "Incident report",
      w: 620,
      h: 660,
      render: (ctl) => (
        <IncidentDetailView
          incidentId={incidentId}
          access={access}
          canManage={canManage}
          onClose={ctl.close}
        />
      )
    });

  return (
    <IncidentsList access={access} canManage={canManage} onSelect={openIncident} />
  );
}

type StatusFilter = "all" | "draft" | "filed";

function IncidentsList({
  access,
  canManage,
  onSelect
}: {
  access: SurfaceProps["access"];
  canManage: boolean;
  onSelect: (id: string, incidentNumber?: number) => void;
}) {
  const ws = useWorkspace();
  const types = useIncidentTypes();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [type, setType] = useState(ALL_TYPES);
  const [query, setQuery] = useState("");
  const search = useDebounced(query.trim().toLowerCase());

  const incidents = useQuery({
    queryKey: ["cad", "incidents", { status, type }],
    queryFn: () =>
      api.listIncidents({
        ...(status === "all" ? {} : { status }),
        ...(type === ALL_TYPES ? {} : { type })
      }),
    placeholderData: keepPreviousData
  });

  const filtered = useMemo(() => {
    const list = incidents.data?.incidents ?? [];
    if (!search) return list;
    return list.filter((incident) =>
      [`#${incident.incidentNumber}`, String(incident.incidentNumber), incident.title, incident.location]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search))
    );
  }, [incidents.data, search]);

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {canManage ? (
          <Button
            type="button"
            size="xs"
            onClick={() =>
              ws.openFloat({
                dedupeKey: "new-incident",
                title: "New incident report",
                w: 600,
                h: 640,
                render: (ctl) => (
                  <IncidentForm
                    access={access}
                    onSaved={(incident) => {
                      ctl.close();
                      onSelect(incident.id, incident.incidentNumber);
                    }}
                    onCancel={ctl.close}
                  />
                )
              })
            }
          >
            New report
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar className="flex-wrap">
        <div className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Structure fire, Pine Avenue"
            className="h-8 pl-8"
            aria-label="Search incident reports"
          />
        </div>
        <Select value={status} onValueChange={(value) => value && setStatus(value as StatusFilter)}>
          <SelectTrigger className="h-8 w-28 shrink-0" aria-label="Report status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="draft">Drafts</SelectItem>
            <SelectItem value="filed">Filed</SelectItem>
          </SelectContent>
        </Select>
        <Select value={type} onValueChange={(value) => value && setType(value)}>
          <SelectTrigger className="h-8 w-32 shrink-0" aria-label="Incident type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TYPES}>All types</SelectItem>
            {types.offeredWith(type).map(({ key, label }) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PanelToolbar>

      <div className="min-h-0 flex-1 overflow-auto">
        {incidents.isPending ? (
          <LoadingState label="Loading incidents…" />
        ) : incidents.isError ? (
          <ErrorState
            title="Couldn't load incidents"
            description={errorMessage(incidents.error)}
            onRetry={() => void incidents.refetch()}
          />
        ) : filtered.length === 0 ? (
          <PanelEmpty
            title={search ? "No matching reports" : "No incident reports"}
            description={
              search
                ? "Try a number, a title or a street."
                : "Reports from fire, medical and rescue calls show up here."
            }
          />
        ) : (
          <ul>
            {filtered.map((incident) => (
              <li key={incident.id}>
                <PanelRow onClick={() => onSelect(incident.id, incident.incidentNumber)}>
                  <span className="min-w-8 shrink-0 tabular-nums text-muted-foreground">
                    #{incident.incidentNumber}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{incident.title}</span>
                    <span className="block truncate text-muted-foreground">
                      {[incident.location, formatDateTime(incident.occurredAt)].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  {incident.status === "draft" ? <Badge variant="warning">Draft</Badge> : null}
                  <IncidentType type={incident.type} />
                  {incident.department ? <DepartmentPlate department={incident.department} /> : null}
                </PanelRow>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function IncidentDetailView({
  incidentId,
  access,
  canManage,
  onClose
}: {
  incidentId: string;
  access: SurfaceProps["access"];
  canManage: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const ws = useWorkspace();
  const { openFloat, canOpenSurface } = ws;
  const { confirm, confirmDialog } = useConfirm();

  const detail = useQuery({
    queryKey: ["cad", "incident", incidentId],
    queryFn: () => api.getIncident(incidentId)
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["cad", "incident", incidentId] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "incidents"] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
  };

  const file = useMutation({
    mutationFn: () => api.fileIncident(incidentId),
    onSuccess: () => {
      invalidate();
      toast({ title: "Report filed", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const remove = useMutation({
    mutationFn: () => api.deleteIncident(incidentId),
    onSuccess: () => {
      invalidate();
      toast({ title: "Report deleted", variant: "success" });
      onClose();
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const incident = detail.data?.incident;
  const canOpenCalls = canOpenSurface("dispatch-calls");

  const openEdit = () =>
    openFloat({
      dedupeKey: `edit-incident:${incidentId}`,
      title: `Edit incident #${incident!.incidentNumber}`,
      w: 600,
      h: 640,
      render: (ctl) => (
        <IncidentForm
          access={access}
          incident={incident}
          onSaved={() => {
            ctl.close();
            invalidate();
          }}
          onCancel={ctl.close}
        />
      )
    });

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        {detail.isPending ? (
          <LoadingState label="Loading incident…" />
        ) : detail.isError ? (
          <ErrorState
            title="Couldn't load incident"
            description={errorMessage(detail.error)}
            onRetry={() => void detail.refetch()}
          />
        ) : (
          <div className="space-y-5 p-4">
            <div className="space-y-3">
              <DetailHeader
                title={detail.data.incident.title}
                meta={
                  <>
                    #{detail.data.incident.incidentNumber}
                    {detail.data.incident.authorName ? ` by ${detail.data.incident.authorName}` : ""},{" "}
                    {formatDateTime(detail.data.incident.occurredAt)}
                  </>
                }
                actions={
                  canManage ? (
                    <>
                      {detail.data.incident.status === "draft" ? (
                        <Button size="sm" onClick={() => file.mutate()} loading={file.isPending}>
                          File report
                        </Button>
                      ) : null}
                      <Button variant="outline" size="sm" onClick={openEdit}>
                        Edit
                      </Button>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label="Delete this report"
                        loading={remove.isPending}
                        onClick={() =>
                          confirm({
                            title: `Delete incident #${detail.data.incident.incidentNumber}?`,
                            description:
                              "Its patient notes and rescue log are deleted too. This can't be undone.",
                            confirmLabel: "Delete report",
                            destructive: true,
                            onConfirm: () => remove.mutateAsync().then(() => undefined)
                          })
                        }
                      >
                        <Trash2 />
                      </IconButton>
                    </>
                  ) : null
                }
              />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <IncidentType type={detail.data.incident.type} />
                {detail.data.department ? (
                  <DepartmentPlate department={detail.data.department} />
                ) : null}
                {detail.data.incident.status === "draft" ? (
                  <Badge variant="warning">Draft</Badge>
                ) : detail.data.incident.filedAt ? (
                  <span className="text-muted-foreground">
                    Filed {formatDateTime(detail.data.incident.filedAt)}
                  </span>
                ) : null}
              </div>
              {placeLabel(detail.data.incident) ? (
                <p className="font-semibold">{placeLabel(detail.data.incident)}</p>
              ) : null}
              {detail.data.call ? (
                <p className="text-sm">
                  From{" "}
                  {canOpenCalls ? (
                    <TextLink
                      onClick={() =>
                        openCallDetail(ws, ws.access, detail.data.call!.id, detail.data.call!.callNumber)
                      }
                    >
                      call #{detail.data.call.callNumber}
                    </TextLink>
                  ) : (
                    `call #${detail.data.call.callNumber}`
                  )}
                  , {detail.data.call.type}
                </p>
              ) : null}
            </div>

            {detail.data.incident.narrative ? (
              <p className="whitespace-pre-wrap text-sm">{detail.data.incident.narrative}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No report text yet.</p>
            )}

            {detail.data.patientCareNotesEnabled ? (
              <PatientNotesSection
                incidentId={incidentId}
                detail={detail.data}
                canManage={canManage}
                onChanged={invalidate}
                onConfirm={confirm}
              />
            ) : null}

            <RescueLogsSection
              incidentId={incidentId}
              detail={detail.data}
              canManage={canManage}
              onChanged={invalidate}
              onConfirm={confirm}
            />
          </div>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}

type Confirm = ReturnType<typeof useConfirm>["confirm"];

function PatientNotesSection({
  incidentId,
  detail,
  canManage,
  onChanged,
  onConfirm
}: {
  incidentId: string;
  detail: IncidentDetail;
  canManage: boolean;
  onChanged: () => void;
  onConfirm: Confirm;
}) {
  const { toast } = useToast();
  const ws = useWorkspace();
  const canOpenCivilians = ws.canOpenSurface("civilians");
  const [patientName, setPatientName] = useState("");
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [transport, setTransport] = useState("");
  const [vitals, setVitals] = useState({ bp: "", hr: "", rr: "", spo2: "" });
  const [narrative, setNarrative] = useState("");

  const setVital = (key: keyof typeof vitals) => (event: ChangeEvent<HTMLInputElement>) =>
    setVitals((prev) => ({ ...prev, [key]: event.target.value }));

  const add = useMutation({
    mutationFn: () => {
      const cleanVitals = Object.fromEntries(
        Object.entries(vitals).filter(([, value]) => value.trim())
      );
      return api.addPatientNote(incidentId, {
        patientName: patientName.trim() || null,
        chiefComplaint: chiefComplaint.trim() || null,
        vitals: Object.keys(cleanVitals).length > 0 ? cleanVitals : null,
        transport: transport.trim() || null,
        narrative: narrative.trim()
      });
    },
    onSuccess: () => {
      setPatientName("");
      setChiefComplaint("");
      setTransport("");
      setVitals({ bp: "", hr: "", rr: "", spo2: "" });
      setNarrative("");
      onChanged();
      toast({ title: "Patient added", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const remove = useMutation({
    mutationFn: (noteId: string) => api.removePatientNote(incidentId, noteId),
    onSuccess: () => {
      onChanged();
      toast({ title: "Patient note deleted", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-3">
      <SectionHeading>Patients</SectionHeading>

      {detail.patientNotes.length === 0 ? (
        <SectionEmpty>No patients.</SectionEmpty>
      ) : (
        <RowList>
          {detail.patientNotes.map((note) => (
            <li key={note.id} className="flex items-start gap-3 py-3 text-sm first:pt-0">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-semibold">
                  {note.patientCharacterId && note.patientCharacterName && canOpenCivilians ? (
                    <TextLink
                      onClick={() =>
                        openCivilian(ws, ws.access, note.patientCharacterId!, note.patientCharacterName)
                      }
                    >
                      {note.patientCharacterName}
                    </TextLink>
                  ) : (
                    note.patientCharacterName ?? note.patientName ?? "Unnamed patient"
                  )}
                  {note.chiefComplaint ? `, ${note.chiefComplaint}` : ""}
                </p>
                {note.vitals && Object.values(note.vitals).some(Boolean) ? (
                  <p className="flex flex-wrap gap-x-4 tabular-nums">
                    {note.vitals.bp ? <Vital label="BP" value={note.vitals.bp} /> : null}
                    {note.vitals.hr ? <Vital label="HR" value={note.vitals.hr} /> : null}
                    {note.vitals.rr ? <Vital label="RR" value={note.vitals.rr} /> : null}
                    {note.vitals.spo2 ? <Vital label="SpO₂" value={note.vitals.spo2} /> : null}
                  </p>
                ) : null}
                <p className="whitespace-pre-wrap break-words">{note.narrative}</p>
                {note.transport ? <p>{note.transport}</p> : null}
                <p className="text-muted-foreground">
                  {note.authorName ?? "Staff"}, {formatDateTime(note.createdAt)}
                </p>
              </div>
              {canManage ? (
                <IconButton
                  size="xs"
                  variant="ghost"
                  label="Delete this patient note"
                  loading={remove.isPending && remove.variables === note.id}
                  onClick={() =>
                    onConfirm({
                      title: "Delete this patient note?",
                      description: "The patient's vitals and care notes go with it. This can't be undone.",
                      confirmLabel: "Delete note",
                      destructive: true,
                      onConfirm: () => remove.mutateAsync(note.id).then(() => undefined)
                    })
                  }
                >
                  <Trash2 />
                </IconButton>
              ) : null}
            </li>
          ))}
        </RowList>
      )}

      {canManage ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (narrative.trim()) add.mutate();
          }}
        >
          <Stack gap="sm">
            <Field>
              <FieldLabel>Patient name</FieldLabel>
              <FieldControl>
                <Input
                  value={patientName}
                  onChange={(event) => setPatientName(event.target.value)}
                  placeholder="Jane Doe"
                  maxLength={120}
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Chief complaint</FieldLabel>
              <FieldControl>
                <Input
                  value={chiefComplaint}
                  onChange={(event) => setChiefComplaint(event.target.value)}
                  placeholder="Chest pain"
                  maxLength={200}
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Vitals</FieldLabel>
              <div className="grid grid-cols-4 gap-2">
                <Input value={vitals.bp} onChange={setVital("bp")} placeholder="120/80" maxLength={40} aria-label="Blood pressure" />
                <Input value={vitals.hr} onChange={setVital("hr")} placeholder="88" maxLength={40} aria-label="Heart rate" />
                <Input value={vitals.rr} onChange={setVital("rr")} placeholder="16" maxLength={40} aria-label="Respiratory rate" />
                <Input value={vitals.spo2} onChange={setVital("spo2")} placeholder="97%" maxLength={40} aria-label="Oxygen saturation" />
              </div>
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
            <Field required>
              <FieldLabel>Care notes</FieldLabel>
              <FieldControl>
                <Textarea
                  value={narrative}
                  onChange={(event) => setNarrative(event.target.value)}
                  placeholder="Alert, chest pain for 20 minutes, given oxygen"
                  rows={2}
                  maxLength={5000}
                />
              </FieldControl>
            </Field>
            <div>
              <Button type="submit" size="sm" variant="outline" loading={add.isPending} disabled={!narrative.trim()}>
                Add patient
              </Button>
            </div>
          </Stack>
        </form>
      ) : null}
    </section>
  );
}

/** One reading, such as "BP 120/80". */
function Vital({ label, value }: { label: string; value: string }) {
  return (
    <span>
      <span className="text-muted-foreground">{label}</span> {value}
    </span>
  );
}

function RescueLogsSection({
  incidentId,
  detail,
  canManage,
  onChanged,
  onConfirm
}: {
  incidentId: string;
  detail: IncidentDetail;
  canManage: boolean;
  onChanged: () => void;
  onConfirm: Confirm;
}) {
  const { toast } = useToast();
  const [description, setDescription] = useState("");
  const [outcome, setOutcome] = useState("");

  const add = useMutation({
    mutationFn: () =>
      api.addRescueLog(incidentId, {
        description: description.trim(),
        outcome: outcome.trim() || null
      }),
    onSuccess: () => {
      setDescription("");
      setOutcome("");
      onChanged();
      toast({ title: "Entry added", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const remove = useMutation({
    mutationFn: (entryId: string) => api.removeRescueLog(incidentId, entryId),
    onSuccess: () => {
      onChanged();
      toast({ title: "Entry deleted", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-3">
      <SectionHeading>Rescue log</SectionHeading>

      {detail.rescueLogs.length === 0 ? (
        <SectionEmpty>Nothing logged yet.</SectionEmpty>
      ) : (
        <RowList>
          {detail.rescueLogs.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 py-3 text-sm first:pt-0">
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-wrap break-words">{entry.description}</p>
                {entry.outcome ? <p>{entry.outcome}</p> : null}
                <p className="text-muted-foreground">
                  {entry.authorName ?? "Staff"}, {formatDateTime(entry.occurredAt)}
                </p>
              </div>
              {canManage ? (
                <IconButton
                  size="xs"
                  variant="ghost"
                  label="Delete this log entry"
                  loading={remove.isPending && remove.variables === entry.id}
                  onClick={() =>
                    onConfirm({
                      title: "Delete this log entry?",
                      description: "This can't be undone.",
                      confirmLabel: "Delete entry",
                      destructive: true,
                      onConfirm: () => remove.mutateAsync(entry.id).then(() => undefined)
                    })
                  }
                >
                  <Trash2 />
                </IconButton>
              ) : null}
            </li>
          ))}
        </RowList>
      )}

      {canManage ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (description.trim()) add.mutate();
          }}
        >
          <Stack gap="sm">
            <Field required>
              <FieldLabel>Action</FieldLabel>
              <FieldControl>
                <Input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Extricated occupant from vehicle"
                  maxLength={2000}
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Outcome</FieldLabel>
              <FieldControl>
                <Input
                  value={outcome}
                  onChange={(event) => setOutcome(event.target.value)}
                  placeholder="Transported to hospital, stable"
                  maxLength={500}
                />
              </FieldControl>
            </Field>
            <div>
              <Button type="submit" size="sm" variant="outline" loading={add.isPending} disabled={!description.trim()}>
                Add entry
              </Button>
            </div>
          </Stack>
        </form>
      ) : null}
    </section>
  );
}
