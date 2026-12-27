import { useMemo, useState, type ChangeEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Flame,
  HeartPulse,
  LifeBuoy,
  Pencil,
  Plus,
  Search,
  Trash2
} from "lucide-react";
import {
  Badge,
  Button,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  IconButton,
  Input,
  LoadingState,
  PanelToolbar,
  SegmentedControl,
  SegmentedControlItem,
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
import { PanelEmpty, SectionEmpty, SectionHeading } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useWorkspace } from "../workspace/workspace-context";
import { useDebounced } from "../../lib/use-debounced";
import { IncidentForm } from "./incident-form-dialog";
import { IncidentStatusBadge, IncidentTypeBadge } from "./shared";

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
      icon: <Flame />,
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
        {incidents.data ? <Badge variant="neutral">{filtered.length}</Badge> : null}
        {canManage ? (
          <Button
            type="button"
            size="xs"
            onClick={() =>
              ws.openFloat({
                dedupeKey: "new-incident",
                title: "New incident report",
                icon: <Flame />,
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
            <Plus aria-hidden />
            New report
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <div className="border-b border-border px-3 py-2">
        <SegmentedControl value={status} onValueChange={(value) => value && setStatus(value as StatusFilter)}>
          <SegmentedControlItem value="all">All</SegmentedControlItem>
          <SegmentedControlItem value="draft">Drafts</SegmentedControlItem>
          <SegmentedControlItem value="filed">Filed</SegmentedControlItem>
        </SegmentedControl>
      </div>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Structure fire, Pine Avenue, 118…"
            className="h-8 pl-8"
            aria-label="Search incident reports"
          />
        </div>
        <Select value={type} onValueChange={(value) => value && setType(value)}>
          <SelectTrigger className="h-8 w-[7rem] text-xs" aria-label="Incident type">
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
            icon={<Flame aria-hidden />}
            title={search ? "No matching reports" : "No incident reports"}
            description={
              search
                ? "No report matches that number, title or location."
                : "Reports written up after a fire, medical or rescue call show up here."
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((incident) => (
              <li key={incident.id}>
                <button
                  type="button"
                  onClick={() => onSelect(incident.id, incident.incidentNumber)}
                  className="flex w-full items-start gap-3 px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent [[data-density=compact]_&]:py-1.5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">#{incident.incidentNumber}</span>
                      <span className="truncate text-sm font-medium">{incident.title}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {new Date(incident.occurredAt).toLocaleString()}
                      {incident.departmentName ? ` · ${incident.departmentName}` : ""}
                      {incident.callNumber ? ` · Call #${incident.callNumber}` : ""}
                    </span>
                    {incident.patientNoteCount > 0 || incident.rescueLogCount > 0 ? (
                      <span className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                        {incident.patientNoteCount > 0 ? (
                          <span className="flex items-center gap-1">
                            <HeartPulse aria-hidden className="size-3" />
                            {incident.patientNoteCount}
                          </span>
                        ) : null}
                        {incident.rescueLogCount > 0 ? (
                          <span className="flex items-center gap-1">
                            <LifeBuoy aria-hidden className="size-3" />
                            {incident.rescueLogCount}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <IncidentTypeBadge type={incident.type} />
                    <IncidentStatusBadge status={incident.status} />
                  </span>
                </button>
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
      toast({ title: "Report removed", variant: "success" });
      onClose();
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const incident = detail.data?.incident;
  const canOpenCalls = canOpenSurface("dispatch-calls");

  return (
    <div className="flex h-full flex-col">
      {canManage && incident ? (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <div className="ml-auto flex items-center gap-2">
            {incident.status === "draft" ? (
              <Button size="xs" onClick={() => file.mutate()} loading={file.isPending}>
                <CheckCircle2 aria-hidden />
                File report
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="xs"
              onClick={() =>
                openFloat({
                  dedupeKey: `edit-incident:${incidentId}`,
                  title: `Edit incident #${incident.incidentNumber}`,
                  icon: <Pencil />,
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
                })
              }
            >
              <Pencil aria-hidden />
              Edit
            </Button>
            <IconButton
              size="sm"
              variant="ghost"
              label="Delete this report"
              loading={remove.isPending}
              onClick={() =>
                confirm({
                  title: `Delete incident #${incident.incidentNumber}?`,
                  description:
                    "This permanently removes the report along with its patient care notes and rescue log. This can't be undone.",
                  confirmLabel: "Delete report",
                  destructive: true,
                  onConfirm: () => remove.mutateAsync().then(() => undefined)
                })
              }
            >
              <Trash2 />
            </IconButton>
          </div>
        </div>
      ) : null}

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
            <header className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm text-muted-foreground">#{detail.data.incident.incidentNumber}</span>
                <h2 className="text-lg font-semibold">{detail.data.incident.title}</h2>
                <IncidentTypeBadge type={detail.data.incident.type} />
                <IncidentStatusBadge status={detail.data.incident.status} />
              </div>
              <p className="text-sm text-muted-foreground">
                {new Date(detail.data.incident.occurredAt).toLocaleString()}
                {detail.data.department ? ` · ${detail.data.department.name}` : ""}
                {detail.data.incident.authorName ? ` · ${detail.data.incident.authorName}` : ""}
                {detail.data.incident.filedAt
                  ? ` · filed ${new Date(detail.data.incident.filedAt).toLocaleString()}`
                  : ""}
              </p>
              {detail.data.incident.location || detail.data.incident.postal ? (
                <p className="text-sm text-muted-foreground">
                  {[
                    detail.data.incident.location,
                    detail.data.incident.postal ? `Postal ${detail.data.incident.postal}` : null
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
              {detail.data.call ? (
                <p className="text-sm text-muted-foreground">
                  Linked to{" "}
                  {canOpenCalls ? (
                    <button
                      type="button"
                      onClick={() => openCallDetail(ws, ws.access, detail.data.call!.id, detail.data.call!.callNumber)}
                      className="font-medium text-primary underline-offset-2 hover:underline"
                    >
                      call #{detail.data.call.callNumber}
                    </button>
                  ) : (
                    <span className="font-medium">call #{detail.data.call.callNumber}</span>
                  )}{" "}
                  — {detail.data.call.type}
                </p>
              ) : null}
            </header>

            {detail.data.incident.narrative ? (
              <p className="whitespace-pre-wrap text-sm">{detail.data.incident.narrative}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No narrative recorded.</p>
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
      toast({ title: "Patient note added", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const remove = useMutation({
    mutationFn: (noteId: string) => api.removePatientNote(incidentId, noteId),
    onSuccess: () => {
      onChanged();
      toast({ title: "Patient note removed", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <SectionHeading icon={<HeartPulse aria-hidden />}>Patient care notes</SectionHeading>

      {detail.patientNotes.length === 0 ? (
        <SectionEmpty
          icon={<HeartPulse aria-hidden />}
          title="No patient care notes"
          description={canManage ? "Record patient contacts, vitals and transport below." : undefined}
        />
      ) : (
        <ul className="space-y-1.5">
          {detail.patientNotes.map((note) => (
            <li key={note.id} className="rounded-md border border-border px-3 py-2 text-sm">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  {note.patientCharacterId && note.patientCharacterName && canOpenCivilians ? (
                    // The patient is a registered character — the crew should be
                    // one click from their record, not reading a name off a page.
                    <button
                      type="button"
                      onClick={() =>
                        openCivilian(
                          ws,
                          ws.access,
                          note.patientCharacterId!,
                          note.patientCharacterName
                        )
                      }
                      className="font-medium text-primary underline-offset-2 hover:underline"
                    >
                      {note.patientCharacterName}
                    </button>
                  ) : note.patientName || note.patientCharacterName ? (
                    <p className="font-medium">{note.patientCharacterName ?? note.patientName}</p>
                  ) : null}
                  {note.chiefComplaint ? (
                    <p className="text-xs">
                      <span className="font-medium text-muted-foreground">CC:</span> {note.chiefComplaint}
                    </p>
                  ) : null}
                  {note.vitals && Object.values(note.vitals).some(Boolean) ? (
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {note.vitals.bp ? <VitalChip label="BP" value={note.vitals.bp} /> : null}
                      {note.vitals.hr ? <VitalChip label="HR" value={note.vitals.hr} /> : null}
                      {note.vitals.rr ? <VitalChip label="RR" value={note.vitals.rr} /> : null}
                      {note.vitals.spo2 ? <VitalChip label="SpO₂" value={note.vitals.spo2} /> : null}
                    </div>
                  ) : null}
                  <p className="mt-0.5 whitespace-pre-wrap break-words">{note.narrative}</p>
                  {note.transport ? (
                    <p className="mt-0.5 text-xs">
                      <span className="font-medium text-muted-foreground">Transport:</span> {note.transport}
                    </p>
                  ) : null}
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {note.authorName ?? "Staff"} · {new Date(note.createdAt).toLocaleString()}
                  </span>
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
                        description:
                          "The patient contact, vitals and care narrative are removed from the report. This can't be undone.",
                        confirmLabel: "Delete note",
                        destructive: true,
                        onConfirm: () => remove.mutateAsync(note.id).then(() => undefined)
                      })
                    }
                  >
                    <Trash2 />
                  </IconButton>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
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
                  placeholder="Transported to St. Mary's"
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
                  placeholder="Patient presented with…"
                  rows={2}
                  maxLength={5000}
                />
              </FieldControl>
            </Field>
            <div>
              <Button type="submit" size="sm" variant="outline" loading={add.isPending} disabled={!narrative.trim()}>
                <Plus aria-hidden />
                Add note
              </Button>
            </div>
          </Stack>
        </form>
      ) : null}
    </section>
  );
}

/** A compact vitals reading chip (e.g. "BP 120/80"). */
function VitalChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 text-[11px] tabular-nums">
      <span className="font-medium text-muted-foreground">{label}</span>
      {value}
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
      toast({ title: "Rescue log added", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const remove = useMutation({
    mutationFn: (entryId: string) => api.removeRescueLog(incidentId, entryId),
    onSuccess: () => {
      onChanged();
      toast({ title: "Rescue log removed", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <SectionHeading icon={<LifeBuoy aria-hidden />}>Rescue log</SectionHeading>

      {detail.rescueLogs.length === 0 ? (
        <SectionEmpty
          icon={<LifeBuoy aria-hidden />}
          title="No rescue actions logged"
          description={canManage ? "Log what the crew did, in the order they did it." : undefined}
        />
      ) : (
        <ul className="space-y-1.5">
          {detail.rescueLogs.map((entry) => (
            <li key={entry.id} className="rounded-md border border-border px-3 py-2 text-sm">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap break-words">{entry.description}</p>
                  {entry.outcome ? (
                    <p className="text-xs text-muted-foreground">Outcome: {entry.outcome}</p>
                  ) : null}
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {entry.authorName ?? "Staff"} · {new Date(entry.occurredAt).toLocaleString()}
                  </span>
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
                        description: "The action and its outcome are removed from the report. This can't be undone.",
                        confirmLabel: "Delete entry",
                        destructive: true,
                        onConfirm: () => remove.mutateAsync(entry.id).then(() => undefined)
                      })
                    }
                  >
                    <Trash2 />
                  </IconButton>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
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
                <Plus aria-hidden />
                Add log entry
              </Button>
            </div>
          </Stack>
        </form>
      ) : null}
    </section>
  );
}
