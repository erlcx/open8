import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Field,
  FieldControl,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea
} from "@open8/ui";

import { api, type CadAccess, type DepartmentRef, type IncidentReport } from "../../lib/api";
import { useIncidentTypes } from "../../lib/cad-options";
import { toDateTimeInput } from "../../lib/dates";
import { callStatusLabel } from "../dispatch/shared";
import { DialogForm } from "../records/form-dialog";

const NO_CALL = "__none__";
const NO_DEPARTMENT = "__none__";

/** Write or edit a fire or EMS report. Goes inside a `FormDialog`. */
export function IncidentForm({
  access,
  incident,
  department,
  onSaved,
  onCancel
}: {
  access: CadAccess;
  /** Edit mode when set; otherwise creates a new report. */
  incident?: IncidentReport;
  /** The report's department, which needn't be one of the writer's own. */
  department?: DepartmentRef | null;
  onSaved: (incident: IncidentReport) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(incident);
  const queryClient = useQueryClient();

  const types = useIncidentTypes();
  const [type, setType] = useState(incident?.type ?? types.offered[0].key);
  const [title, setTitle] = useState(incident?.title ?? "");
  const [narrative, setNarrative] = useState(incident?.narrative ?? "");
  const [location, setLocation] = useState(incident?.location ?? "");
  const [postal, setPostal] = useState(incident?.postal ?? "");
  const [occurredAt, setOccurredAt] = useState(toDateTimeInput(incident?.occurredAt ?? new Date()));
  const [callId, setCallId] = useState<string>(incident?.callId ?? NO_CALL);
  const [departmentId, setDepartmentId] = useState<string>(incident?.departmentId ?? NO_DEPARTMENT);

  // Reports are mostly written once the call is over, so closed ones are offered too.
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
      onSaved(saved);
    }
  });

  const canSubmit = title.trim().length > 0;

  return (
    <DialogForm
      submitLabel={isEdit ? "Save changes" : "Save draft"}
      canSubmit={canSubmit}
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={() => mutation.mutate()}
      onCancel={onCancel}
    >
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
          <FieldLabel>Date and time</FieldLabel>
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
            placeholder="Structure fire on Grand Avenue"
            maxLength={200}
            autoFocus
            required
          />
        </FieldControl>
      </Field>

      <Field>
        <FieldLabel>What happened</FieldLabel>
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
              placeholder="Grand Avenue"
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
          <FieldLabel>Call</FieldLabel>
          <Select value={callId} onValueChange={setCallId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CALL}>No call</SelectItem>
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
              {incident?.departmentId &&
              department &&
              !access.departments.some(({ id }) => id === incident.departmentId) ? (
                <SelectItem value={incident.departmentId}>{department.name}</SelectItem>
              ) : null}
              {access.departments.map((dept) => (
                <SelectItem key={dept.id} value={dept.id}>
                  {dept.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
    </DialogForm>
  );
}
