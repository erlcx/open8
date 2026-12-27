import { Fragment, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, X } from "lucide-react";
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DepartmentPlate,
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
  Textarea,
  useToast
} from "@open8/ui";
import type { CallStatus } from "@open8/types";

import { api, type CadAccess, type Call, type CallDetail as CallDetailData } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { useCallPriorities } from "../../lib/cad-options";
import { formatDateTime, formatTime } from "../../lib/dates";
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
import { DetailHeader, PanelEmpty, SectionEmpty, SectionHeading } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useWorkspace } from "../workspace/workspace-context";
import { BoardCell, BoardGroup, BoardRow, BoardTable, WIDE_CELL } from "./board-table";
import { CallForm } from "./call-form-dialog";
import {
  CALL_STATUSES,
  callStatusLabel,
  Elapsed,
  placeLabel,
  PrioritySquare,
  UnitStatus
} from "./shared";

type Workspace = ReturnType<typeof useWorkspace>;

/** The board's status scope: the live open board, or one archived status. */
type StatusFilter = "open" | CallStatus;

/** How long a call may sit without a unit before its clock turns amber. */
const WAIT_WARNING_MS = 3 * 60_000;

/** Whether the member runs the board: assigning, closing and cancelling calls. */
export function canOperateBoard({ capabilities }: CadAccess): boolean {
  return capabilities.canManageCalls || capabilities.canDispatch || capabilities.canManageFireEms;
}

/** Open a call's detail as a floating window (the popup model). */
export function openCallDetail(
  ws: Workspace,
  access: CadAccess,
  callId: string,
  callNumber?: number | null
) {
  ws.openFloat({
    dedupeKey: `call:${callId}`,
    title: callNumber ? `Call #${callNumber}` : "Call",
    w: 560,
    h: 580,
    render: (ctl) => (
      <CallDetail
        access={access}
        callId={callId}
        canManage={canOperateBoard(access)}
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
export function CallsSurface({ access }: SurfaceProps) {
  const canManage = canOperateBoard(access);
  const canCreate = canManage || access.capabilities.canSelfDispatch;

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

  const waiting = sorted.filter((call) => call.units.length === 0);
  const groups =
    scope === "open"
      ? [
          { label: "Waiting", calls: waiting },
          { label: "Active", calls: sorted.filter((call) => call.units.length > 0) }
        ].filter((group) => group.calls.length > 0)
      : [{ label: callStatusLabel(scope), calls: sorted }];

  const canShowMap = ws.canOpenSurface("dispatch-map");

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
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
            placeholder="Traffic stop, Park Street"
            className="h-8 pl-8"
            aria-label="Filter calls"
          />
        </div>
        <Select value={scope} onValueChange={(value) => value && setScope(value as StatusFilter)}>
          <SelectTrigger className="h-8 w-32 shrink-0" aria-label="Call status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">All open</SelectItem>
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
            title={query ? "No matching calls" : scope === "open" ? "No open calls" : "No calls"}
            description={
              query
                ? "Try a call number, a type or a street."
                : scope === "open"
                  ? "New calls show up here."
                  : `No calls are ${callStatusLabel(scope).toLowerCase()}.`
            }
          />
        ) : (
          <BoardTable
            columns={["Priority and number", "Type and location", "Units", "Postal", "Time"]}
          >
            {groups.map((group) => (
              <Fragment key={group.label}>
                <BoardGroup label={group.label} count={group.calls.length} />
                {group.calls.map((call) => (
                  <CallTableRow
                    key={call.id}
                    call={call}
                    canManage={canManage}
                    onSelect={() => openCallDetail(ws, access, call.id, call.callNumber)}
                    onShowMap={
                      canShowMap && plottable.has(call.id)
                        ? () => ws.openSurface("dispatch-map", call.id)
                        : undefined
                    }
                  />
                ))}
              </Fragment>
            ))}
          </BoardTable>
        )}
      </div>
    </div>
  );
}

/** One call. Clicking it opens the call; right-click has its actions. */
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
        <BoardRow
          interactive
          tabIndex={0}
          onClick={onSelect}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSelect();
          }}
        >
          <BoardCell>
            <span className="flex items-center gap-2.5">
              <PrioritySquare priority={call.priority} />
              <span className="min-w-7 text-sm tabular-nums text-muted-foreground">
                #{call.callNumber}
              </span>
            </span>
          </BoardCell>
          <BoardCell className="w-full max-w-0">
            <span className="block truncate font-semibold">{call.type}</span>
            <span className="block truncate text-[13px] text-muted-foreground">
              {call.location ?? call.description}
            </span>
          </BoardCell>
          <BoardCell>
            <span className="flex items-center justify-end gap-1">
              {call.units.slice(0, 2).map((unit) => (
                <span key={unit.id} className="rounded bg-secondary px-1.5 text-[13px] leading-6">
                  <span className="text-callsign">{unit.callsign ?? unit.memberName}</span>
                </span>
              ))}
              {call.units.length > 2 ? (
                <span className="text-[13px] text-muted-foreground">+{call.units.length - 2}</span>
              ) : null}
            </span>
          </BoardCell>
          <BoardCell className={`${WIDE_CELL} text-right text-callsign`}>{call.postal}</BoardCell>
          <BoardCell className="min-w-14 text-right">
            {call.status === "resolved" || call.status === "cancelled" ? (
              <span className="text-muted-foreground">{formatDateTime(call.createdAt)}</span>
            ) : (
              <Elapsed
                since={call.createdAt}
                className="font-semibold"
                warnAfterMs={call.units.length === 0 ? WAIT_WARNING_MS : undefined}
              />
            )}
          </BoardCell>
        </BoardRow>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-[11rem]">
        <ContextMenuItem onSelect={onSelect}>Open call</ContextMenuItem>
        {onShowMap ? (
          <ContextMenuItem onSelect={onShowMap}>Show on map</ContextMenuItem>
        ) : null}
        {canManage && call.status === "assigned" ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => markActive.mutate()}>Mark active</ContextMenuItem>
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
  const canEdit = access.capabilities.canManageCalls || access.capabilities.canManageFireEms;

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
            <div className="space-y-3">
              <DetailHeader
                lead={<PrioritySquare priority={detail.data.call.priority} className="mt-0.5" />}
                title={detail.data.call.type}
                meta={
                  <>
                    {callStatusLabel(detail.data.call.status)},{" "}
                    {isOpen ? (
                      <Elapsed since={detail.data.call.createdAt} />
                    ) : (
                      formatDateTime(detail.data.call.createdAt)
                    )}
                  </>
                }
                actions={
                  canManage && isOpen ? (
                    <>
                      {detail.data.call.status === "assigned" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => markActive.mutate()}
                          loading={markActive.isPending}
                        >
                          Mark active
                        </Button>
                      ) : null}
                      {canEdit ? (
                        <Button variant="outline" size="sm" onClick={openEdit}>
                          Edit
                        </Button>
                      ) : null}
                    </>
                  ) : null
                }
              />
              {placeLabel(detail.data.call) ? (
                <p className="font-semibold">{placeLabel(detail.data.call)}</p>
              ) : null}
              <p className="whitespace-pre-wrap text-sm">{detail.data.call.description}</p>
              {detail.data.call.closingSummary ? (
                <p className="text-sm">
                  <span className="font-semibold">How it ended: </span>
                  {detail.data.call.closingSummary}
                </p>
              ) : null}
            </div>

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
                <SectionHeading>Close call</SectionHeading>
                <Textarea
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  placeholder="Driver cited for 15 over, vehicle released at scene."
                  rows={2}
                  maxLength={2000}
                />
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => close.mutate()} loading={close.isPending}>
                    Close call
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={cancel.isPending}
                    onClick={() =>
                      confirm({
                        title: `Cancel call #${detail.data.call.callNumber}?`,
                        description:
                          "Use this when the call wasn't real or wasn't needed. Its units are cleared. This can't be undone.",
                        confirmLabel: "Cancel call",
                        destructive: true,
                        onConfirm: () => cancel.mutateAsync().then(() => undefined)
                      })
                    }
                  >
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
      <SectionHeading>Units</SectionHeading>

      {detail.units.length === 0 ? (
        <SectionEmpty>No units assigned.</SectionEmpty>
      ) : (
        <ul>
          {detail.units.map((unit) => (
            <li key={unit.id} className="flex min-h-9 items-center gap-3 text-sm">
              {unit.callsign ? <span className="text-callsign">{unit.callsign}</span> : null}
              <span className="min-w-0 truncate">{unit.memberName}</span>
              {unit.department ? <DepartmentPlate department={unit.department} /> : null}
              <UnitStatus status={unit.status} className="ml-auto" />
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
              placeholder={assignable.length === 0 ? "No units available" : "Add a unit"}
            />
          </SelectTrigger>
          <SelectContent>
            {assignable.map((unit) => (
              <SelectItem key={unit.id} value={unit.id}>
                <span className="flex min-w-0 items-center gap-2">
                  {unit.callsign ? <span className="text-callsign">{unit.callsign}</span> : null}
                  <span className="min-w-0 truncate">{unit.memberName}</span>
                  <UnitStatus status={unit.status} />
                  {unit.assignedCallNumber !== null ? (
                    <span className="text-muted-foreground">on #{unit.assignedCallNumber}</span>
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
      <SectionHeading>Notes</SectionHeading>

      {detail.notes.length === 0 ? (
        <SectionEmpty>No notes on this call.</SectionEmpty>
      ) : (
        <ul className="space-y-1.5">
          {detail.notes.map((note) => (
            <li key={note.id} className="flex gap-3 text-sm">
              <time
                className="shrink-0 tabular-nums text-muted-foreground"
                dateTime={note.createdAt}
                title={formatDateTime(note.createdAt)}
              >
                {formatTime(note.createdAt)}
              </time>
              <p className="min-w-0 whitespace-pre-wrap break-words">
                {note.body} <span className="text-muted-foreground">{note.authorName ?? "Staff"}</span>
              </p>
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
          <div className="flex items-end gap-2">
            <Field className="flex-1">
              <FieldLabel className="sr-only">New note</FieldLabel>
              <Input
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Driver is back in the vehicle"
                maxLength={2000}
              />
            </Field>
            <Button type="submit" variant="outline" loading={add.isPending} disabled={!body.trim()}>
              Add note
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
