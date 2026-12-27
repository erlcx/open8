import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Field, FieldControl, FieldLabel, Input } from "@open8/ui";

import { canStartOwnCall } from "../../lib/access";
import { api, type UnitSummary } from "../../lib/api";
import { useCallPriorities } from "../../lib/cad-options";
import { invalidateDispatch, openCallsQuery } from "../../lib/query";
import { useLiveState } from "../live/live-state";
import { DialogForm, FormDialog } from "../records/form-dialog";
import { useCad } from "../shell/cad-context";
import { useMyUnit } from "./use-duty";

/** "Traffic stop", for whoever is on duty and may start their own calls. */
export function TrafficStopButton({
  plate,
  onStarted
}: {
  /** Filled in when it's about a vehicle that was just looked up. */
  plate?: string;
  onStarted?: (plate: string | null) => void;
}) {
  const access = useCad();
  const { unit } = useMyUnit();
  const calls = useQuery({ ...openCallsQuery(), enabled: unit !== null });
  const [open, setOpen] = useState(false);
  if (!unit || !canStartOwnCall(access)) return null;
  const current = calls.data?.find((call) => call.id === unit.assignedCallId);
  // Already stopping this one.
  if (plate && current?.plate === plate) return null;

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Traffic stop
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Traffic stop">
        <TrafficStopForm
          unit={unit}
          plate={plate}
          onCancel={() => setOpen(false)}
          onStarted={(stopped) => {
            setOpen(false);
            onStarted?.(stopped);
          }}
        />
      </FormDialog>
    </>
  );
}

function TrafficStopForm({
  unit,
  plate: knownPlate = "",
  onStarted,
  onCancel
}: {
  unit: UnitSummary;
  plate?: string;
  onStarted: (plate: string | null) => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const priorities = useCallPriorities();
  const { state, status } = useLiveState();
  // Where they are in the game, if the game says so.
  const here =
    status === "live"
      ? state?.players.find((player) => player.robloxId === unit.robloxUserId)?.location
      : null;
  const [plate, setPlate] = useState(knownPlate);
  const [location, setLocation] = useState(here?.street ?? "");
  const [postal, setPostal] = useState(here?.postal ?? "");

  const start = useMutation({
    mutationFn: () =>
      api.createCall({
        type: "Traffic stop",
        // A stop is routine until it isn't.
        priority: priorities.offered.at(-1)?.key,
        description: "",
        plate: plate.trim() || null,
        location: location.trim() || null,
        postal: postal.trim() || null,
        attachOwnUnit: true
      }),
    onSuccess: (call) => {
      invalidateDispatch(queryClient);
      onStarted(call.plate);
    }
  });

  return (
    <DialogForm
      submitLabel="Start traffic stop"
      canSubmit
      pending={start.isPending}
      error={start.error}
      onSubmit={() => start.mutate()}
      onCancel={onCancel}
    >
      <Field>
        <FieldLabel>Plate</FieldLabel>
        <FieldControl>
          <Input
            value={plate}
            onChange={(event) => setPlate(event.target.value.toUpperCase())}
            placeholder="XFL809"
            maxLength={20}
            autoComplete="off"
            autoFocus={!knownPlate}
            className="font-display font-bold placeholder:font-sans placeholder:font-normal"
          />
        </FieldControl>
      </Field>
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <Field>
          <FieldLabel>Place</FieldLabel>
          <FieldControl>
            <Input
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder="Highway 62"
              maxLength={240}
              autoFocus={Boolean(knownPlate)}
            />
          </FieldControl>
        </Field>
        <Field>
          <FieldLabel>Postal</FieldLabel>
          <FieldControl>
            <Input
              value={postal}
              onChange={(event) => setPostal(event.target.value)}
              placeholder="502"
              maxLength={40}
            />
          </FieldControl>
        </Field>
      </div>
      {unit.assignedCallNumber !== null ? (
        <p className="text-sm text-muted-foreground">
          This takes you off call #{unit.assignedCallNumber}.
        </p>
      ) : null}
    </DialogForm>
  );
}
