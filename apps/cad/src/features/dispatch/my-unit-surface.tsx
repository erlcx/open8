import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, MapPin, PhoneCall, Plus, Radio, UserPlus } from "lucide-react";
import { Badge, Button, EmptyState, ErrorState, Kbd, LoadingState, useToast } from "@openten8/ui";

import { api } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@openten8/api-client";
import { useUnitStatuses } from "../../lib/cad-options";
import { invalidateDispatch, unitsQuery } from "../../lib/query";
import { useLiveState } from "../workspace/live-state";
import { useWorkspace } from "../workspace/workspace-context";
import { CallForm } from "./call-form-dialog";
import { GoOnDutyDialog } from "./go-on-duty-dialog";
import { Elapsed, UnitStatusBadge } from "./shared";

/**
 * "My Unit" — the responder's home. Off duty, it's a single Go-on-duty action.
 * On duty, it's a compact status console: callsign + service, the current status
 * with time-in-status, the current call, one-tap (or one-key) status changes, and
 * (with self-dispatch) starting your own on-view call. This is what makes the CAD
 * one role-independent tool: a unit works from here, no dispatcher required.
 */
export function MyUnitSurface({ access }: SurfaceProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { settable } = useUnitStatuses();
  const { openSurface, canOpenSurface, openFloat } = useWorkspace();
  const { state, status: liveStatus } = useLiveState();
  const [onDutyOpen, setOnDutyOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const canOpenCalls = canOpenSurface("dispatch-calls");

  const openNewCall = () =>
    openFloat({
      dedupeKey: "new-call",
      title: "New call",
      icon: <PhoneCall />,
      w: 520,
      h: 500,
      render: (ctl) => (
        <CallForm
          onSaved={(call) => {
            ctl.close();
            // A self-dispatch-only responder can't see the calls board; opening
            // it would write an invisible tile into their layout instead.
            if (canOpenCalls) openSurface("dispatch-calls", call.id);
          }}
          onCancel={ctl.close}
        />
      )
    });

  const units = useQuery(unitsQuery());

  const myUnit = units.data?.find((unit) => unit.membershipId === access.membershipId) ?? null;
  const canGoOnDuty = access.capabilities.canManageUnits || access.capabilities.canManageFireEms;
  const canSelfDispatch =
    access.capabilities.canSelfDispatch ||
    access.capabilities.canManageCalls ||
    access.capabilities.canDispatch;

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
      <div className="flex h-full items-center justify-center p-4">
        <EmptyState
          icon={<Radio aria-hidden />}
          title="You're off duty"
          description={
            canGoOnDuty
              ? "Go on duty to start working as a unit."
              : "Your role can't go on duty in this community."
          }
          action={
            canGoOnDuty ? (
              <Button size="sm" onClick={() => setOnDutyOpen(true)}>
                <UserPlus aria-hidden />
                Go on duty
              </Button>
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
      </div>
    );
  }

  const livePlayer =
    liveStatus === "live" && myUnit.robloxUserId
      ? state?.players.find((player) => player.robloxId === myUnit.robloxUserId) ?? null
      : null;
  const liveWhere = livePlayer?.location
    ? [livePlayer.location.street, livePlayer.location.postal ? `Postal ${livePlayer.location.postal}` : null]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <div
      ref={panelRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="flex h-full flex-col outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {/* Identity */}
      <div className="border-b border-border p-3">
        <div className="flex items-center gap-2">
          {myUnit.callsign ? <span className="font-mono text-base font-semibold">{myUnit.callsign}</span> : null}
          <span className="truncate text-sm text-muted-foreground">{myUnit.memberName}</span>
          {myUnit.departmentName ? <Badge variant="outline">{myUnit.departmentName}</Badge> : null}
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <UnitStatusBadge status={myUnit.status} />
          <span className="text-xs text-muted-foreground">
            <Elapsed since={myUnit.statusSince} /> in status · on duty <Elapsed since={myUnit.onDutyAt} />
          </span>
        </div>
        {liveWhere ? (
          <div className="mt-1 flex items-center gap-1 text-xs text-success">
            <MapPin aria-hidden className="size-3 shrink-0" />
            {liveWhere} · live
          </div>
        ) : null}
      </div>

      {/* Current call */}
      <div className="border-b border-border px-3 py-2 text-sm">
        {myUnit.assignedCallId && myUnit.assignedCallNumber !== null ? (
          canOpenCalls ? (
            <button
              type="button"
              onClick={() => openSurface("dispatch-calls", myUnit.assignedCallId!)}
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              On call #{myUnit.assignedCallNumber}
            </button>
          ) : (
            <span className="font-medium">On call #{myUnit.assignedCallNumber}</span>
          )
        ) : (
          <span className="text-muted-foreground">No active call</span>
        )}
      </div>

      {/* Status hotkeys — the number beside each label is its key. */}
      <div className="flex flex-wrap gap-1.5 p-3">
        {settable.map(({ key, label }, index) => (
          <Button
            key={key}
            size="xs"
            variant={myUnit.status === key ? "primary" : "outline"}
            disabled={setStatus.isPending}
            onClick={() => setStatus.mutate(key)}
          >
            {label}
            {index < 9 ? <Kbd className="ml-1">{index + 1}</Kbd> : null}
          </Button>
        ))}
      </div>

      <div className="mt-auto flex items-center gap-2 border-t border-border p-3">
        {canSelfDispatch ? (
          <Button size="sm" variant="outline" onClick={openNewCall}>
            <Plus aria-hidden />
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
          <LogOut aria-hidden />
          Off duty
        </Button>
      </div>
    </div>
  );
}
