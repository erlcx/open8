import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, cn, DepartmentPlate, ErrorState, LoadingState, useToast } from "@open8/ui";

import { api } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { optionSolid, useUnitStatuses } from "../../lib/cad-options";
import { invalidateDispatch, openCallsQuery, unitsQuery } from "../../lib/query";
import { useLiveState } from "../workspace/live-state";
import { PanelEmpty } from "../workspace/section";
import { useWorkspace } from "../workspace/workspace-context";
import { CallForm } from "./call-form-dialog";
import { canOperateBoard, openCallDetail } from "./calls-surface";
import { GoOnDutyDialog } from "./go-on-duty-dialog";
import { Elapsed, placeLabel, PrioritySquare, UnitStatus } from "./shared";

/**
 * "My unit", the responder's home. Off duty it's a single way to go on duty. On duty it
 * shows your callsign and status, status changes by tap or number key, and your current
 * call, so a unit can work without a dispatcher.
 */
export function MyUnitSurface({ access }: SurfaceProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { settable } = useUnitStatuses();
  const ws = useWorkspace();
  const { canOpenSurface, openFloat } = ws;
  const { state, status: liveStatus } = useLiveState();
  const [onDutyOpen, setOnDutyOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const canOpenCalls = canOpenSurface("dispatch-calls");

  const openNewCall = () =>
    openFloat({
      dedupeKey: "new-call",
      title: "New call",
      w: 520,
      h: 500,
      render: (ctl) => (
        <CallForm
          onSaved={(call) => {
            ctl.close();
            if (canOpenCalls) openCallDetail(ws, access, call.id, call.callNumber);
          }}
          onCancel={ctl.close}
        />
      )
    });

  const units = useQuery(unitsQuery());
  const calls = useQuery({ ...openCallsQuery(), enabled: canOpenCalls });

  const myUnit = units.data?.find((unit) => unit.membershipId === access.membershipId) ?? null;
  const canGoOnDuty = access.capabilities.canManageUnits || access.capabilities.canManageFireEms;
  const canSelfDispatch =
    access.capabilities.canSelfDispatch || canOperateBoard(access);

  const setStatus = useMutation({
    mutationFn: (next: string) => api.setUnitStatus(myUnit!.id, { status: next }),
    onSuccess: () => invalidateDispatch(queryClient),
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const offDuty = useMutation({
    mutationFn: () => api.goOffDuty(myUnit!.id),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      toast({ title: "Off duty", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  /**
   * Number keys set status while this panel has focus — the "one-tap status
   * changes" the panel is for. Scoped to the panel (not the window) so typing a
   * digit in any other surface can't change a unit's status by accident.
   */
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!myUnit || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable='true']")) return;
    const index = Number(event.key) - 1;
    const next = settable[index]?.key;
    if (!next || next === myUnit.status) return;
    event.preventDefault();
    setStatus.mutate(next);
  };

  if (units.isPending) return <LoadingState label="Loading your unit…" />;
  if (units.isError) {
    return (
      <ErrorState
        title="Couldn't load your unit"
        description={errorMessage(units.error)}
        onRetry={() => void units.refetch()}
      />
    );
  }

  if (!myUnit) {
    return (
      <>
        <PanelEmpty
          title="You're off duty"
          description={canGoOnDuty ? undefined : "None of your ranks can go on duty."}
          action={
            canGoOnDuty ? (
              <Button onClick={() => setOnDutyOpen(true)}>Go on duty</Button>
            ) : undefined
          }
        />
        {canGoOnDuty ? (
          <GoOnDutyDialog
            access={access}
            open={onDutyOpen}
            onOpenChange={setOnDutyOpen}
            onDone={() => undefined}
          />
        ) : null}
      </>
    );
  }

  const livePlayer =
    liveStatus === "live" && myUnit.robloxUserId
      ? state?.players.find((player) => player.robloxId === myUnit.robloxUserId) ?? null
      : null;
  const liveWhere = livePlayer?.location
    ? [livePlayer.location.street, livePlayer.location.postal ? `postal ${livePlayer.location.postal}` : null]
        .filter(Boolean)
        .join(", ")
    : null;
  const call = calls.data?.find((entry) => entry.id === myUnit.assignedCallId) ?? null;

  return (
    <div
      ref={panelRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="flex min-h-full flex-col gap-4 px-4 pb-4 pt-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-2xl leading-8 text-callsign">
            {myUnit.callsign ?? myUnit.memberName}
          </p>
          {liveWhere ? (
            <p className="truncate text-[13px] text-muted-foreground">{liveWhere}</p>
          ) : null}
        </div>
        <div className="text-sm">
          <UnitStatus status={myUnit.status} className="font-semibold" />
          <Elapsed since={myUnit.statusSince} className="block text-right text-muted-foreground" />
        </div>
        {myUnit.department ? <DepartmentPlate department={myUnit.department} /> : null}
      </div>

      {/* The number under each status is its key. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-1.5">
        {settable.map(({ key, label, color }, index) => {
          const current = myUnit.status === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={current}
              disabled={setStatus.isPending}
              onClick={() => (current ? undefined : setStatus.mutate(key))}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center rounded px-1.5 text-[13px] font-semibold leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                current ? optionSolid[color] : "bg-secondary hover:bg-accent",
                !current && color === "destructive" && "text-destructive"
              )}
            >
              {label}
              {index < 9 ? (
                <span className={cn("text-xs font-normal", !current && "text-muted-foreground")}>
                  {index + 1}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {call ? (
        <button
          type="button"
          onClick={() => openCallDetail(ws, access, call.id, call.callNumber)}
          className="flex items-start gap-3 rounded bg-secondary p-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PrioritySquare priority={call.priority} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">
              {call.type} <span className="font-normal text-muted-foreground">#{call.callNumber}</span>
            </span>
            <span className="block text-sm">{placeLabel(call)}</span>
          </span>
        </button>
      ) : (
        <p className="text-sm text-muted-foreground">
          {myUnit.assignedCallNumber !== null
            ? `You're on call #${myUnit.assignedCallNumber}.`
            : "You're not on a call."}
        </p>
      )}

      <div className="mt-auto flex items-center gap-2">
        {canSelfDispatch ? (
          <Button size="sm" variant="outline" onClick={openNewCall}>
            New call
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          loading={offDuty.isPending}
          onClick={() => offDuty.mutate()}
        >
          Go off duty
        </Button>
      </div>
    </div>
  );
}
