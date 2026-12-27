import type { ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { IncomingCall } from "@open8/types";

import { canRunBoard } from "../../lib/access";
import { api, type CallRow } from "../../lib/api";
import { SectionEmpty } from "../../components/section";
import { Elapsed, placeLabel } from "../dispatch/shared";
import { useLiveState } from "../live/live-state";
import { useCad } from "../shell/cad-context";
import { incomingAsCall, incomingCaller, incomingPlace } from "./board-data";
import { CallHeading, PanelFrame } from "./call-panel";
import { useRefreshBoard } from "./use-board-actions";

/** A 911 from the game: what is known about it, and the button that makes it a call. */
export function IncomingPanel({
  call,
  onCreated,
  back
}: {
  /** Undefined once the game no longer lists it. */
  call: IncomingCall | undefined;
  onCreated: (call: CallRow) => void;
  back?: ReactNode;
}) {
  const canCreate = canRunBoard(useCad());
  const { toast } = useToast();
  const refresh = useRefreshBoard();
  const { state } = useLiveState();
  const create = useMutation({
    mutationFn: (from: IncomingCall) =>
      api.createCall(incomingAsCall(from, incomingCaller(from, state?.players ?? []))),
    onSuccess: onCreated,
    onSettled: refresh,
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  if (!call) {
    return (
      <PanelFrame label="911 call" back={back}>
        <SectionEmpty>That 911 call is over.</SectionEmpty>
      </PanelFrame>
    );
  }

  const caller = incomingCaller(call, state?.players ?? []);
  const others = (call.playerRobloxIds ?? []).filter((id) => id !== call.callerRobloxId).length;
  return (
    <PanelFrame
      label="911 call"
      back={back}
      footer={
        canCreate ? (
          <div className="flex justify-end">
            <Button loading={create.isPending} onClick={() => create.mutate(call)}>
              Create call
            </Button>
          </div>
        ) : null
      }
    >
      <CallHeading
        lead={
          <span className="inline-flex rounded border border-warning px-1.5 text-[13px] font-bold leading-6 text-warning">
            911
          </span>
        }
        title={call.description || "911 call"}
        time={<Elapsed since={call.startedAt} />}
      />
      <div className="space-y-3 text-[15px] leading-[22px]">
        <p>{placeLabel(incomingPlace(call)) || <span className="text-muted-foreground">No place given.</span>}</p>
        <p className="text-sm">
          {call.team ? (
            <>
              For <span className="font-semibold">{call.team}</span>.{" "}
            </>
          ) : null}
          {caller ? (
            <>
              Called by <span className="font-semibold">{caller}</span>
            </>
          ) : (
            "The caller has left the game or isn't known."
          )}
          {others > 0 ? `, with ${others} ${others === 1 ? "other player" : "other players"}` : null}
        </p>
        {call.clearedAt ? (
          <p className="text-sm text-muted-foreground">This call is over in the game.</p>
        ) : null}
      </div>
    </PanelFrame>
  );
}
