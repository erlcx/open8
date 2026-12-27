import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  PanelFooter,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  useToast
} from "@open8/ui";

import { api, type CadAccess, type IncidentReport } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { useIncidentTypes } from "../../lib/cad-options";
import { callStatusLabel } from "../dispatch/shared";

const NO_CALL = "__none__";
const NO_DEPARTMENT = "__none__";

/** Format an ISO timestamp into a `datetime-local` input value (local time). */
function toLocalInput(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The incident-report create/edit form — plain content for a floating window, no modal. */
export function IncidentForm({
  access,
  incident,
  onSaved,
  onCancel
}: {
  access: CadAccess;
  /** Edit mode when set; otherwise creates a new report. */
  incident?: IncidentReport;
  onSaved: (incident: IncidentReport) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(incident);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const types = useIncidentTypes();
  const [type, setType] = useState(incident?.type ?? types.offered[0].key);
  const [title, setTitle] = useState(incident?.title ?? "");
  const [narrative, setNarrative] = useState(incident?.narrative ?? "");
  const [location, setLocation] = useState(incident?.location ?? "");
  const [postal, setPostal] = useState(incident?.postal ?? "");
  const [occurredAt, setOccurredAt] = useState(incident?.occurredAt ? toLocalInput(incident.occurredAt) : "");
  const [callId, setCallId] = useState<string>(incident?.callId ?? NO_CALL);
  const [departmentId, setDepartmentId] = useState<string>(incident?.departmentId ?? NO_DEPARTMENT);

  /**
   * Reports are written up *after* the run, so the call being reported on is
   * almost always closed by then — listing only the open board meant the call
   * you actually wanted could never be picked. Resolved calls are merged in,
   * newest first.
   */
  const linkableCalls = useQuery({
    queryKey: ["cad", "calls", "linkable"],
    queryFn: async () => {
      const [open, resolved] = await Promise.all([
        api.listCalls(),
        api.listCalls("resolved")
      ]);
      const byId = new Map(open.map((call) => [call.id, call]));
      for (const call of resolved) byId.set(call.id, call);
      return [...byId.values()].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    },
    staleTime: 30_000
  });

  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        type,
        title: title.trim(),
        narrative: narrative.trim() || null,
        location: location.trim() || null,
        postal: postal.trim() || null,
        occurredAt: occurredAt ? new Date(occurredAt).toISOString() : undefined,
        callId: callId === NO_CALL ? null : callId,
        departmentId: departmentId === NO_DEPARTMENT ? null : departmentId
      };
      if (isEdit && incident) {
        return api.updateIncident(incident.id, body);
      }
      return api.createIncident(body);
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["cad", "incidents"] });
      if (isEdit) queryClient.invalidateQueries({ queryKey: ["cad", "incident", saved.id] });
      // A new report is created as a draft — "filed" is a separate, deliberate
      // action on the report itself.
      toast({
        title: isEdit ? "Incident updated" : "Draft report created",
        description: isEdit ? undefined : "File it from the report when it's complete.",
        variant: "success"
      });
      onSaved(saved);
    }
  });

  const canSubmit = title.trim().length > 0;

  return (
    <form
      className="flex h-full flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) mutation.mutate();
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 pb-4 pt-1">
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save report</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field required>
            <FieldLabel>Type</FieldLabel>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {types.offeredWith(incident?.type ?? type).map(({ key, label }) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Occurred at</FieldLabel>
            <FieldControl>
              <Input
                type="datetime-local"
                value={occurredAt}
                onChange={(event) => setOccurredAt(event.target.value)}
              />
            </FieldControl>
          </Field>
        </div>

        <Field required>
          <FieldLabel>Title</FieldLabel>
          <FieldControl>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Structure fire on Pine Avenue"
              maxLength={200}
              autoFocus
              required
            />
          </FieldControl>
        </Field>

        <Field>
          <FieldLabel>Narrative</FieldLabel>
          <FieldControl>
            <Textarea
              value={narrative}
              onChange={(event) => setNarrative(event.target.value)}
              placeholder="On arrival, crews found heavy smoke showing from the second floor"
              rows={4}
              maxLength={5000}
            />
          </FieldControl>
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Location</FieldLabel>
            <FieldControl>
              <Input
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Pine Avenue"
                maxLength={240}
              />
            </FieldControl>
          </Field>
          <Field>
            <FieldLabel>Postal</FieldLabel>
            <FieldControl>
              <Input
                value={postal}
                onChange={(event) => setPostal(event.target.value)}
                placeholder="218"
                maxLength={40}
              />
            </FieldControl>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Linked call</FieldLabel>
            <Select value={callId} onValueChange={setCallId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CALL}>No linked call</SelectItem>
                {(linkableCalls.data ?? []).map((call) => (
                  <SelectItem key={call.id} value={call.id}>
                    #{call.callNumber} {call.type}
                    {call.status === "resolved" || call.status === "cancelled"
                      ? ` (${callStatusLabel(call.status).toLowerCase()})`
                      : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Department</FieldLabel>
            <Select value={departmentId} onValueChange={setDepartmentId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_DEPARTMENT}>No department</SelectItem>
                {access.departments.map((dept) => (
                  <SelectItem key={dept.id} value={dept.id}>
                    {dept.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>

      <PanelFooter className="justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={mutation.isPending} disabled={!canSubmit}>
          {isEdit ? "Save changes" : "Create draft"}
        </Button>
      </PanelFooter>
    </form>
  );
}
