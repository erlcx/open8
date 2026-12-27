import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Checkbox,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  LoadingState,
  PanelFooter,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  useToast
} from "@openten8/ui";
import { Radio } from "lucide-react";

import { api, type CallRow } from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { useCallPriorities } from "../../lib/cad-options";
import { invalidateDispatch, unitsQuery } from "../../lib/query";
import { SectionEmpty } from "../workspace/section";
import { UnitStatusBadge } from "./shared";

export interface CallFormInitial {
  type?: string;
  priority?: string;
  description?: string;
  location?: string;
  postal?: string;
  /** The in-game 911 externalId, when converting one into a real call. */
  externalRef?: string;
}

/**
 * The call create/edit form — plain content, no modal. Rendered inside a floating
 * window (the CAD popup model): docked widgets never swap their own content; a
 * "New call" spawns this in a draggable, minimizable float.
 */
export function CallForm({
  call,
  initial,
  assignUnits = false,
  onSaved,
  onCancel
}: {
  /** Edit mode when set; otherwise creates a new call. */
  call?: CallRow;
  /** Starting values (e.g. converting an in-game 911). Ignored in edit mode. */
  initial?: CallFormInitial;
  /** Show an on-duty unit picker (dispatchers) and attach the picks on create. */
  assignUnits?: boolean;
  onSaved: (call: CallRow) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(call);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const priorities = useCallPriorities();
  const [type, setType] = useState(call?.type ?? initial?.type ?? "");
  const [priority, setPriority] = useState(
    () =>
      call?.priority ??
      initial?.priority ??
      priorities.offered.find((option) => option.isDefault)!.key
  );
  const [description, setDescription] = useState(call?.description ?? initial?.description ?? "");
  const [location, setLocation] = useState(call?.location ?? initial?.location ?? "");
  const [postal, setPostal] = useState(call?.postal ?? initial?.postal ?? "");
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);

  const showUnitPicker = assignUnits && !isEdit;
  const units = useQuery({ ...unitsQuery(), enabled: showUnitPicker });
  // Available units first, then by callsign — the pool a dispatcher assigns from.
  const pickableUnits = useMemo(() => {
    const list = (units.data ?? []).filter((unit) => unit.status !== "off_duty");
    return list.sort(
      (a, b) =>
        (a.status === "available" ? 0 : 1) - (b.status === "available" ? 0 : 1) ||
        (a.callsign ?? a.memberName).localeCompare(b.callsign ?? b.memberName)
    );
  }, [units.data]);

  const mutation = useMutation({
    mutationFn: async (): Promise<{ call: CallRow; assigned: number; failures: unknown[] }> => {
      const body = {
        type: type.trim(),
        priority,
        description: description.trim(),
        location: location.trim() || null,
        postal: postal.trim() || null
      };
      if (isEdit && call) {
        return { call: await api.updateCall(call.id, body), assigned: 0, failures: [] };
      }
      const saved = await api.createCall({ ...body, externalRef: initial?.externalRef ?? null });
      if (selectedUnits.length === 0) return { call: saved, assigned: 0, failures: [] };
      // Attaching is best-effort — a failed attach must never lose the call — but
      // the result has to be counted, not assumed: reporting "3 assigned" when
      // every assignment failed is a lie the dispatcher acts on.
      const results = await Promise.allSettled(
        selectedUnits.map((unitId) => api.assignUnit(saved.id, unitId))
      );
      const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
      return { call: saved, assigned: results.length - failures.length, failures };
    },
    onSuccess: ({ call: saved, assigned, failures }) => {
      invalidateDispatch(queryClient);
      if (failures.length > 0) {
        toast({
          title:
            assigned > 0
              ? `Call created · ${assigned} of ${assigned + failures.length} units assigned`
              : "Call created · no units could be assigned",
          description: errorMessage(failures[0]),
          variant: "destructive"
        });
      } else {
        toast({
          title: isEdit
            ? "Call updated"
            : assigned > 0
              ? `Call created · ${assigned} unit${assigned === 1 ? "" : "s"} assigned`
              : "Call created",
          variant: "success"
        });
      }
      onSaved(saved);
    }
  });

  const toggleUnit = (unitId: string) =>
    setSelectedUnits((prev) => (prev.includes(unitId) ? prev.filter((id) => id !== unitId) : [...prev, unitId]));

  const canSubmit = type.trim().length > 0 && description.trim().length > 0;

  return (
    <form
      className="flex h-full flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) mutation.mutate();
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save call</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field required>
            <FieldLabel>Type</FieldLabel>
            <FieldControl>
              <Input
                value={type}
                onChange={(event) => setType(event.target.value)}
                placeholder="Traffic stop"
                maxLength={120}
                autoFocus
                required
              />
            </FieldControl>
          </Field>
          <Field required>
            <FieldLabel>Priority</FieldLabel>
            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {priorities.offeredWith(call?.priority ?? priority).map(({ key, label }) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Field required>
          <FieldLabel>Description</FieldLabel>
          <FieldControl>
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Caller reports a black sedan speeding on the highway."
              rows={3}
              maxLength={2000}
              required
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
                placeholder="Park Street"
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

        {showUnitPicker ? (
          <Field>
            <FieldLabel>
              Assign units
              {selectedUnits.length > 0 ? (
                <span className="ml-1 font-normal text-muted-foreground">· {selectedUnits.length} selected</span>
              ) : null}
            </FieldLabel>
            {units.isPending ? (
              <LoadingState label="Loading units…" className="py-6" />
            ) : pickableUnits.length === 0 ? (
              <SectionEmpty
                icon={<Radio aria-hidden />}
                title="No units on duty"
                description="Nobody is on duty to assign right now — you can still create the call."
              />
            ) : (
              <div className="max-h-40 space-y-1 overflow-auto rounded-md border border-border p-1">
                {pickableUnits.map((unit) => {
                  const active = selectedUnits.includes(unit.id);
                  return (
                    <label
                      key={unit.id}
                      className={`flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors ${
                        active ? "bg-accent text-accent-foreground" : "hover:bg-accent/50"
                      }`}
                    >
                      <Checkbox checked={active} onCheckedChange={() => toggleUnit(unit.id)} />
                      {unit.callsign ? <span className="font-mono font-medium">{unit.callsign}</span> : null}
                      <span className="min-w-0 flex-1 truncate">{unit.memberName}</span>
                      <UnitStatusBadge status={unit.status} />
                    </label>
                  );
                })}
              </div>
            )}
          </Field>
        ) : null}
      </div>

      <PanelFooter className="justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={mutation.isPending} disabled={!canSubmit}>
          {isEdit ? "Save changes" : "Create call"}
        </Button>
      </PanelFooter>
    </form>
  );
}
