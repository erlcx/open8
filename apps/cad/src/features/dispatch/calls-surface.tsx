import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  CheckCircle2,
  MapPin,
  Pencil,
  PhoneCall,
  Plus,
  Radio,
  Search,
  StickyNote,
  UserPlus,
  X,
  XCircle
} from "lucide-react";
import {
  Badge,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  ErrorState,
  Field,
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
  TableBody,
  TableRow,
  Textarea,
  useToast
} from "@openten8/ui";
import type { CallStatus } from "@openten8/types";

import { api, type CadAccess, type Call, type CallDetail as CallDetailData } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@openten8/api-client";
import { useCallPriorities } from "../../lib/cad-options";
import {
  cadKeys,
  invalidateActivity,
  invalidateCall,
  invalidateCalls,
  invalidateDispatch,
  openCallsQuery,
  unitsQuery
} from "../../lib/query";
import { useDebounced } from "../../lib/use-debounced";
import { ActivityFeed } from "../workspace/activity-feed";
import { useLiveState } from "../workspace/live-state";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty, SectionEmpty, SectionHeading } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { BoardCell, BoardHead, BoardHeader, BoardTable } from "./board-table";
import { CallForm } from "./call-form-dialog";
import {
  CALL_STATUSES,
  CallPriorityBadge,
  CallStatusBadge,
  callStatusLabel,
  Elapsed,
  UnitStatusBadge
} from "./shared";

type Workspace = ReturnType<typeof useWorkspace>;

/** The board's status scope: the live open board, or one archived status. */
type StatusFilter = "open" | CallStatus;

/** Open a call's detail as a floating window (the popup model). */
export function openCallDetail(
  ws: Workspace,
  access: CadAccess,
  canManage: boolean,
  callId: string,
  callNumber?: number | null
) {
  ws.openFloat({
    dedupeKey: `call:${callId}`,
    title: callNumber ? `Call #${callNumber}` : "Call",
    icon: <PhoneCall />,
    w: 560,
    h: 580,
    render: (ctl) => (
      <CallDetail
        access={access}
        callId={callId}
        canManage={canManage}
        onClose={ctl.close}
      />
    )
  });
}

/** Open the "new call" form as a floating window. Dispatchers (`canAssignUnits`)
 *  get a unit picker to attach units on create. Callable from anywhere. */
export function openNewCall(ws: Workspace, canAssignUnits = false) {
  ws.openFloat({
    dedupeKey: "new-call",
    title: "New call",
    icon: <PhoneCall />,
    w: 540,
    h: 580,
    render: (ctl) => (
      <CallForm
        assignUnits={canAssignUnits}
        onSaved={() => ctl.close()}
        onCancel={ctl.close}
      />
    )
  });
}

/**
 * The calls board: a dense, always-on table of calls — the open board by default,
 * with a status scope for reaching resolved/cancelled ones and a text filter over
 * number, type, location and description. Clicking a call — or "New call" — opens
 * a floating window (the CAD popup model); the board itself never swaps its own
 * content. Board operators (`cad.calls.manage`/`cad.dispatch`) manage calls; a
 * responder (`cad.units.manage`) reads the board and self-attaches.
 */
export function CallsSurface({ access, surfaceKey }: SurfaceProps) {
  const ws = useWorkspace();
  const canManage =
    access.capabilities.canManageCalls ||
    access.capabilities.canDispatch ||
    access.capabilities.canManageFireEms;
  const canCreate = canManage || access.capabilities.canSelfDispatch;

  // The open board is always in cache (the websocket writes it), so a call
  // launched from another panel can be titled with its number rather than "Call".
  const open = useQuery(openCallsQuery());

  // Launched from another panel (a unit row's call link, the duty widget):
  // open the target call as a float.
  const [target, clearTarget] = useSurfaceTarget(surfaceKey);
  useEffect(() => {
    if (target) {
      const known = open.data?.find((call) => call.id === target) ?? null;
      openCallDetail(ws, access, canManage, target, known?.callNumber);
      clearTarget();
    }
  }, [target, clearTarget, ws, access, canManage, open.data]);

  return <CallsList access={access} canManage={canManage} canCreate={canCreate} />;
}

function CallsList({
  access,
  canManage,
  canCreate
}: {
  access: CadAccess;
  canManage: boolean;
  canCreate: boolean;
}) {
  const ws = useWorkspace();
  const { state: liveState, status: liveStatus } = useLiveState();
  const [scope, setScope] = useState<StatusFilter>("open");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim().toLowerCase());

  const openBoard = useQuery({ ...openCallsQuery(), enabled: scope === "open" });
  const archived = useQuery({
    queryKey: cadKeys.callsByStatus(scope),
    queryFn: () => api.listCalls(scope as CallStatus),
    enabled: scope !== "open",
    placeholderData: keepPreviousData
  });
  const calls = scope === "open" ? openBoard : archived;

  const priorities = useCallPriorities();

  // Triage order: unassigned first, then by priority (most urgent first), then oldest.
  const sorted = useMemo(() => {
    const matches = (call: Call) =>
      query.length === 0 ||
      [`#${call.callNumber}`, String(call.callNumber), call.type, call.location, call.description]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    return [...(calls.data ?? [])].filter(matches).sort((a, b) => {
      const unassigned = (a.units.length === 0 ? 0 : 1) - (b.units.length === 0 ? 0 : 1);
      if (unassigned !== 0) return unassigned;
      const priority = priorities.position(a.priority) - priorities.position(b.priority);
      if (priority !== 0) return priority;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
  }, [calls.data, query, priorities]);

  // A call converted from an in-game 911 keeps the game's call id in
  // `externalRef`; when that 911 is still live and reported a position, the call
  // has a real place on the map. Only those can honestly be "shown on the map".
  const plottable = useMemo(() => {
    if (liveStatus !== "live" || !liveState) return new Set<string>();
    const positioned = new Set(
      liveState.incomingCalls.filter((incoming) => incoming.position).map((incoming) => incoming.externalId)
    );
    return new Set(
      (calls.data ?? [])
        .filter((call) => call.externalRef && positioned.has(call.externalRef))
        .map((call) => call.id)
    );
  }, [liveState, liveStatus, calls.data]);

  const canShowMap = ws.canOpenSurface("dispatch-map");

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {calls.data ? <Badge variant="neutral">{sorted.length}</Badge> : null}
        {canCreate ? (
          <Button type="button" size="xs" onClick={() => openNewCall(ws, canManage)}>
            <Plus aria-hidden />
            New call
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Traffic stop, Park Street, 118…"
            className="h-8 pl-8"
            aria-label="Filter calls"
          />
        </div>
        <Select value={scope} onValueChange={(value) => value && setScope(value as StatusFilter)}>
          <SelectTrigger className="h-8 w-[7.5rem] text-xs" aria-label="Call status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open board</SelectItem>
            {CALL_STATUSES.map((value) => (
              <SelectItem key={value} value={value}>
                {callStatusLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PanelToolbar>

      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {calls.isPending ? (
          <LoadingState label="Loading calls…" />
        ) : calls.isError ? (
          <ErrorState
            title="Couldn't load calls"
            description={errorMessage(calls.error)}
            onRetry={() => void calls.refetch()}
          />
        ) : sorted.length === 0 ? (
          <PanelEmpty
            icon={<PhoneCall aria-hidden />}
            title={query ? "No matching calls" : scope === "open" ? "No open calls" : "Nothing here"}
            description={
              query
                ? "No call on this board matches that filter."
                : scope === "open"
                  ? "New calls land here as they're created or converted from a 911."
                  : `No ${callStatusLabel(scope as CallStatus).toLowerCase()} calls in this community.`
            }
            action={
              canCreate && !query ? (
                <Button size="sm" onClick={() => openNewCall(ws, canManage)}>
                  <Plus aria-hidden />
                  New call
                </Button>
              ) : undefined
            }
          />
        ) : (
          <BoardTable>
            <BoardHeader>
              <BoardHead className="w-12">Pri</BoardHead>
              <BoardHead className="w-12">#</BoardHead>
              <BoardHead>Type · location</BoardHead>
              <BoardHead className="w-12 text-right">Age</BoardHead>
              <BoardHead className="w-32">Units</BoardHead>
              <BoardHead className="w-20">Status</BoardHead>
            </BoardHeader>
            <TableBody>
              {sorted.map((call) => (
                <CallTableRow
                  key={call.id}
                  call={call}
                  canManage={canManage}
                  onSelect={() => openCallDetail(ws, access, canManage, call.id, call.callNumber)}
                  onShowMap={
                    canShowMap && plottable.has(call.id)
                      ? () => ws.openSurface("dispatch-map", call.id)
                      : undefined
                  }
                />
              ))}
            </TableBody>
          </BoardTable>
        )}
      </div>
    </div>
  );
}

/** One dense call-board row: priority code, type + location, age, assigned
 *  callsigns, status. Row click opens the detail float; right-click has actions. */
function CallTableRow({
  call,
  canManage,
  onSelect,
  onShowMap
}: {
  call: Call;
  canManage: boolean;
  onSelect: () => void;
  onShowMap?: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const markActive = useMutation({
    mutationFn: () => api.setCallStatus(call.id, "active"),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      invalidateCall(queryClient, call.id);
      toast({ title: "Call marked active", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <TableRow
          interactive
          onClick={onSelect}
          className="outline-none [[data-density=compact]_&]:text-xs"
        >
          <BoardCell>
            <CallPriorityBadge priority={call.priority} code />
          </BoardCell>
          <BoardCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
            #{call.callNumber}
          </BoardCell>
          <BoardCell className="max-w-0">
            <span className="block truncate font-medium">{call.type}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {[call.location, call.postal ? `Postal ${call.postal}` : null].filter(Boolean).join(" · ")}
              {(call.location || call.postal) && call.description ? " · " : ""}
              {call.description}
            </span>
          </BoardCell>
          <BoardCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">
            <Elapsed since={call.createdAt} />
          </BoardCell>
          <BoardCell>
            {call.units.length > 0 ? (
              <span className="flex flex-wrap items-center gap-1">
                {call.units.slice(0, 3).map((unit) => (
                  <span
                    key={unit.id}
                    className="rounded bg-secondary px-1 py-0.5 font-mono text-[10px] text-secondary-foreground"
                  >
                    {unit.callsign ?? unit.memberName}
                  </span>
                ))}
                {call.units.length > 3 ? (
                  <span className="text-[10px] text-muted-foreground">+{call.units.length - 3}</span>
                ) : null}
              </span>
            ) : (
              <span className="text-xs font-medium text-warning">Unassigned</span>
            )}
          </BoardCell>
          <BoardCell>
            <span className="flex items-center gap-1">
              <CallStatusBadge status={call.status} />
              {call.noteCount > 0 ? (
                <span className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground">
                  <StickyNote aria-hidden className="size-3" />
                  {call.noteCount}
                </span>
              ) : null}
            </span>
          </BoardCell>
        </TableRow>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-[11rem]">
        <ContextMenuItem onSelect={onSelect}>Open call</ContextMenuItem>
        {onShowMap ? (
          <ContextMenuItem onSelect={onShowMap}>
            <MapPin aria-hidden />
            Show on map
          </ContextMenuItem>
        ) : null}
        {canManage && call.status === "assigned" ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => markActive.mutate()}>
              <Activity aria-hidden />
              Mark active
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Call detail — rendered as floating-window content (no back button; the float
 *  chrome owns close/minimize). Edit opens another float. */
function CallDetail({
  access,
  callId,
  canManage,
  onClose
}: {
  access: CadAccess;
  callId: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [summary, setSummary] = useState("");
  const canSelfServe = access.capabilities.canManageUnits || access.capabilities.canManageFireEms;

  const detail = useQuery({
    queryKey: cadKeys.call(callId),
    queryFn: () => api.getCall(callId),
    staleTime: Infinity
  });

  /** Everything a call action moves: this call, the boards, the audit trail. */
  const refresh = () => {
    invalidateCall(queryClient, callId);
    invalidateCalls(queryClient);
    invalidateActivity(queryClient);
  };

  const close = useMutation({
    mutationFn: () => api.closeCall(callId, summary.trim() || null),
    onSuccess: () => {
      refresh();
      toast({ title: "Call closed", variant: "success" });
      onClose();
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const cancel = useMutation({
    mutationFn: () => api.cancelCall(callId),
    onSuccess: () => {
      refresh();
      toast({ title: "Call cancelled", variant: "success" });
      onClose();
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const markActive = useMutation({
    mutationFn: () => api.setCallStatus(callId, "active"),
    onSuccess: () => {
      refresh();
      toast({ title: "Call marked active", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const call = detail.data?.call;
  const isOpen = call ? call.status !== "resolved" && call.status !== "cancelled" : false;

  const openEdit = () => {
    if (!call) return;
    ws.openFloat({
      dedupeKey: `edit-call:${callId}`,
      title: `Edit call #${call.callNumber}`,
      icon: <Pencil />,
      w: 520,
      h: 500,
      render: (ctl) => (
        <CallForm
          call={call}
          onSaved={() => {
            ctl.close();
            refresh();
          }}
          onCancel={ctl.close}
        />
      )
    });
  };

  return (
    <div className="flex h-full flex-col">
      {canManage && call && isOpen ? (
        <div className="flex items-center gap-2 border-b border-border p-2">
          {call.status === "assigned" ? (
            <Button variant="outline" size="xs" onClick={() => markActive.mutate()} loading={markActive.isPending}>
              <Activity aria-hidden />
              Mark active
            </Button>
          ) : null}
          <Button variant="outline" size="xs" className="ml-auto" onClick={openEdit}>
            <Pencil aria-hidden />
            Edit
          </Button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto">
        {detail.isPending ? (
          <LoadingState label="Loading call…" />
        ) : detail.isError ? (
          <ErrorState
            title="Couldn't load call"
            description={errorMessage(detail.error)}
            onRetry={() => void detail.refetch()}
          />
        ) : (
          <div className="space-y-5 p-4">
            <header className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm text-muted-foreground">#{detail.data.call.callNumber}</span>
                <h2 className="text-lg font-semibold">{detail.data.call.type}</h2>
                <CallPriorityBadge priority={detail.data.call.priority} />
                <CallStatusBadge status={detail.data.call.status} />
              </div>
              {detail.data.call.location || detail.data.call.postal ? (
                <p className="text-sm text-muted-foreground">
                  {[detail.data.call.location, detail.data.call.postal ? `Postal ${detail.data.call.postal}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
              <p className="whitespace-pre-wrap text-sm">{detail.data.call.description}</p>
              {detail.data.call.closingSummary ? (
                <p className="rounded-md border border-border bg-muted/40 p-2 text-sm">
                  <span className="font-medium">Closing summary: </span>
                  {detail.data.call.closingSummary}
                </p>
              ) : null}
            </header>

            <UnitsSection
              callId={callId}
              detail={detail.data}
              canManage={canManage && isOpen}
              canSelfServe={canSelfServe && isOpen}
              membershipId={access.membershipId}
              onChanged={refresh}
            />

            <NotesSection
              callId={callId}
              detail={detail.data}
              canManage={canManage}
              onChanged={refresh}
            />

            {canManage && isOpen ? (
              <section className="space-y-2 border-t border-border pt-4">
                <SectionHeading icon={<CheckCircle2 aria-hidden />}>Close this call</SectionHeading>
                <Textarea
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  placeholder="Driver cited for 15 over; vehicle released at scene."
                  rows={2}
                  maxLength={2000}
                />
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => close.mutate()} loading={close.isPending}>
                    <CheckCircle2 aria-hidden />
                    Resolve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={cancel.isPending}
                    onClick={() =>
                      confirm({
                        title: `Cancel call #${detail.data.call.callNumber}?`,
                        description:
                          "Cancelling closes the call without a resolution and clears every unit attached to it. This can't be undone.",
                        confirmLabel: "Cancel call",
                        destructive: true,
                        onConfirm: () => cancel.mutateAsync().then(() => undefined)
                      })
                    }
                  >
                    <XCircle aria-hidden />
                    Cancel call
                  </Button>
                </div>
              </section>
            ) : null}

            <ActivityFeed
              objectType="cad_call"
              objectId={callId}
              canView={access.capabilities.canReadRecords}
            />
          </div>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}

function UnitsSection({
  callId,
  detail,
  canManage,
  canSelfServe,
  membershipId,
  onChanged
}: {
  callId: string;
  detail: CallDetailData;
  canManage: boolean;
  /** The viewer may attach/clear their own on-duty unit (`cad.units.manage`). */
  canSelfServe: boolean;
  membershipId: string;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const units = useQuery({ ...unitsQuery(), enabled: canManage || canSelfServe });

  // The pool a dispatcher assigns from: on-duty units not already on this call,
  // available ones first — the same rule (and the same labelling) as the picker
  // on the new-call form.
  const assignable = useMemo(
    () =>
      (units.data ?? [])
        .filter((unit) => unit.assignedCallId !== callId && unit.status !== "off_duty")
        .sort(
          (a, b) =>
            (a.status === "available" ? 0 : 1) - (b.status === "available" ? 0 : 1) ||
            (a.callsign ?? a.memberName).localeCompare(b.callsign ?? b.memberName)
        ),
    [units.data, callId]
  );
  const myUnit = canSelfServe
    ? units.data?.find((unit) => unit.membershipId === membershipId) ?? null
    : null;

  const assign = useMutation({
    mutationFn: (unitId: string) => api.assignUnit(callId, unitId),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      onChanged();
      toast({ title: "Unit assigned", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const clear = useMutation({
    mutationFn: (unitId: string) => api.clearUnitFromCall(callId, unitId),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      onChanged();
      toast({ title: "Unit cleared", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-2">
      <SectionHeading icon={<Radio aria-hidden />}>Assigned units</SectionHeading>

      {detail.units.length === 0 ? (
        <SectionEmpty
          icon={<Radio aria-hidden />}
          title="No units assigned"
          description={canManage ? "Pick a unit below to attach one." : undefined}
        />
      ) : (
        <ul className="space-y-1.5">
          {detail.units.map((unit) => (
            <li
              key={unit.id}
              className="flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm"
            >
              {unit.callsign ? <span className="font-mono font-medium">{unit.callsign}</span> : null}
              <span className="min-w-0 flex-1 truncate">{unit.memberName}</span>
              <UnitStatusBadge status={unit.status} />
              {canManage || (canSelfServe && unit.membershipId === membershipId) ? (
                <IconButton
                  size="xs"
                  variant="ghost"
                  label={`Clear ${unit.callsign ?? unit.memberName} from this call`}
                  loading={clear.isPending && clear.variables === unit.id}
                  onClick={() => clear.mutate(unit.id)}
                >
                  <X />
                </IconButton>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canManage ? (
        // Assigning is the dispatcher's most frequent action — picking a unit
        // does it, rather than picking then confirming with a second button.
        <Select
          value=""
          disabled={assignable.length === 0 || assign.isPending}
          onValueChange={(unitId) => unitId && assign.mutate(unitId)}
        >
          <SelectTrigger className="h-9">
            <SelectValue
              placeholder={assignable.length === 0 ? "No units available" : "Assign a unit…"}
            />
          </SelectTrigger>
          <SelectContent>
            {assignable.map((unit) => (
              <SelectItem key={unit.id} value={unit.id}>
                <span className="flex min-w-0 items-center gap-2">
                  {unit.callsign ? <span className="font-mono font-medium">{unit.callsign}</span> : null}
                  <span className="min-w-0 truncate">{unit.memberName}</span>
                  <UnitStatusBadge status={unit.status} />
                  {unit.assignedCallNumber !== null ? (
                    <span className="text-xs text-muted-foreground">on #{unit.assignedCallNumber}</span>
                  ) : null}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {myUnit && myUnit.assignedCallId !== callId ? (
        <Button
          size="sm"
          variant="outline"
          loading={assign.isPending && assign.variables === myUnit.id}
          onClick={() => assign.mutate(myUnit.id)}
        >
          <UserPlus aria-hidden />
          Attach me{myUnit.callsign ? ` (${myUnit.callsign})` : ""}
        </Button>
      ) : null}
    </section>
  );
}

function NotesSection({
  callId,
  detail,
  canManage,
  onChanged
}: {
  callId: string;
  detail: CallDetailData;
  canManage: boolean;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [body, setBody] = useState("");

  const add = useMutation({
    mutationFn: () => api.addCallNote(callId, body.trim()),
    onSuccess: () => {
      setBody("");
      onChanged();
      toast({ title: "Note added", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-2">
      <SectionHeading icon={<StickyNote aria-hidden />}>Dispatch notes</SectionHeading>

      {detail.notes.length === 0 ? (
        <SectionEmpty
          icon={<StickyNote aria-hidden />}
          title="No notes on this call"
          description={canManage ? "Log what dispatch passed on, as it happens." : undefined}
        />
      ) : (
        <ul className="space-y-1.5">
          {detail.notes.map((note) => (
            <li key={note.id} className="rounded-md border border-border px-3 py-2 text-sm">
              <p className="whitespace-pre-wrap break-words">{note.body}</p>
              <span className="mt-1 block text-xs text-muted-foreground">
                {note.authorName ?? "Staff"} · {new Date(note.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canManage ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (body.trim()) add.mutate();
          }}
        >
          <Stack gap="sm">
            <Field>
              <FieldLabel className="sr-only">New note</FieldLabel>
              <Input
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Caller reports the driver is back in the vehicle."
                maxLength={2000}
              />
            </Field>
            <div>
              <Button type="submit" size="sm" variant="outline" loading={add.isPending} disabled={!body.trim()}>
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
