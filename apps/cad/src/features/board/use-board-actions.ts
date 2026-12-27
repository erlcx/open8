import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { withoutAlert } from "../../lib/alerts";
import { canGoOnDuty, canRunBoard } from "../../lib/access";
import { api, type UnitSummary } from "../../lib/api";
import { invalidateDispatch } from "../../lib/query";
import { useCad } from "../shell/cad-context";
import { unitName } from "./board-data";

/** Reload whatever a change to a call or unit can move, in case the websocket is down. */
export function useRefreshBoard() {
  const queryClient = useQueryClient();
  return () => {
    invalidateDispatch(queryClient);
    void queryClient.invalidateQueries({ queryKey: ["cad", "call"] });
  };
}

/** What may be done to a unit from the board. The rows show the result, so only errors speak up. */
export function useUnitActions() {
  const access = useCad();
  const { toast } = useToast();
  const refresh = useRefreshBoard();
  const options = {
    onSettled: refresh,
    onError: (error: unknown) => toast({ title: errorMessage(error), variant: "destructive" })
  };

  const isOwn = (unit: UnitSummary) => unit.membershipId === access.membershipId;
  const send = useMutation({
    mutationFn: ({ unit, callId }: { unit: UnitSummary; callId: string }) => {
      const assign = () => api.assignUnit(callId, unit.id);
      return isOwn(unit) ? withoutAlert(assign) : assign();
    },
    ...options
  });
  const takeOff = useMutation({
    mutationFn: ({ unit, callId }: { unit: UnitSummary; callId: string }) =>
      api.clearUnitFromCall(callId, unit.id),
    ...options
  });
  const setStatus = useMutation({
    mutationFn: ({ unit, status }: { unit: UnitSummary; status: string }) =>
      api.setUnitStatus(unit.id, { status }),
    ...options
  });
  // Its confirmation dialog shows the error.
  const offDuty = useMutation({
    mutationFn: (unit: UnitSummary) => api.goOffDuty(unit.id),
    onSettled: refresh
  });

  return {
    /** Their own unit, or anyone's for whoever runs the board. */
    canControl: (unit: UnitSummary) => canRunBoard(access) || (isOwn(unit) && canGoOnDuty(access)),
    isOwn,
    send: (unit: UnitSummary, callId: string) => {
      if (unit.assignedCallId !== callId) send.mutate({ unit, callId });
    },
    takeOff: (unit: UnitSummary, callId: string) => takeOff.mutate({ unit, callId }),
    setStatus: (unit: UnitSummary, status: string) => setStatus.mutate({ unit, status }),
    confirmOffDuty: (unit: UnitSummary) => ({
      title: isOwn(unit) ? "Go off duty?" : `Take ${unitName(unit)} off duty?`,
      description: unit.assignedCallId
        ? "This also takes the unit off its call."
        : isOwn(unit)
          ? "You disappear from the board until you go on duty again."
          : "They have to go on duty again themselves.",
      confirmLabel: isOwn(unit) ? "Go off duty" : "Take off duty",
      destructive: true,
      onConfirm: async () => {
        await offDuty.mutateAsync(unit);
      }
    })
  };
}

// --- dragging a unit onto a call ------------------------------------------------------

const UNIT_DRAG = "application/x-open8-unit";

export function startUnitDrag(event: React.DragEvent, unit: UnitSummary) {
  event.dataTransfer.setData(UNIT_DRAG, unit.id);
  event.dataTransfer.effectAllowed = "move";
}

export const isUnitDrag = (event: React.DragEvent) => event.dataTransfer.types.includes(UNIT_DRAG);

/** The unit dropped here. It may come from another window, so only its id travels. */
export const droppedUnitId = (event: React.DragEvent) => event.dataTransfer.getData(UNIT_DRAG);
