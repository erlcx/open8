import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DepartmentPlate,
  ErrorState,
  Input,
  LoadingState,
  PanelToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TableBody,
  TableRow,
  useToast
} from "@open8/ui";
import { MapPin, Radio, Search, UserPlus } from "lucide-react";

import { api, type CadAccess, type Call, type UnitSummary } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { optionEdge, useUnitStatuses, type OptionList } from "../../lib/cad-options";
import { invalidateDispatch, openCallsQuery, unitsQuery } from "../../lib/query";
import { openCallDetail } from "./calls-surface";
import { useDebounced } from "../../lib/use-debounced";
import { useLiveState } from "../workspace/live-state";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty, SectionEmpty } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useWorkspace } from "../workspace/workspace-context";
import { BoardCell, BoardHead, BoardHeader, BoardTable } from "./board-table";
import { GoOnDutyDialog } from "./go-on-duty-dialog";
import { Elapsed, UnitStatusBadge } from "./shared";

/** How the board is grouped. Status mirrors the reference's available-pool triage. */
type GroupBy = "status" | "department" | "none";

interface UnitGroup {
  key: string;
  /** A department group header renders a name (+ icon); a status group renders a badge. */
  name: string | null;
  iconUrl: string | null;
  status: string | null;
  units: UnitSummary[];
  available: number;
}

const byNameOnly = (a: UnitSummary, b: UnitSummary) =>
  (a.callsign ?? a.memberName).localeCompare(b.callsign ?? b.memberName);

/** Partition the flat unit list into board groups for the chosen grouping. */
function buildGroups(units: UnitSummary[], groupBy: GroupBy, statuses: OptionList): UnitGroup[] {
  const byStatusThenName = (a: UnitSummary, b: UnitSummary) =>
    statuses.position(a.status) - statuses.position(b.status) || byNameOnly(a, b);

  if (groupBy === "none") {
    const sorted = [...units].sort(byStatusThenName);
    return [
      {
        key: "all",
        name: null,
        iconUrl: null,
        status: null,
        units: sorted,
        available: sorted.filter((u) => u.status === "available").length
      }
    ];
  }

  const groups = new Map<string, UnitGroup>();
  for (const unit of units) {
    const key = groupBy === "status" ? unit.status : unit.departmentId ?? "none";
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        name: groupBy === "department" ? unit.departmentName ?? "No department" : null,
        iconUrl: groupBy === "department" ? unit.departmentIconUrl : null,
        status: groupBy === "status" ? unit.status : null,
        units: [],
        available: 0
      };
      groups.set(key, group);
    }
    group.units.push(unit);
    if (unit.status === "available") group.available += 1;
  }

  for (const group of groups.values()) {
    group.units.sort(groupBy === "status" ? byNameOnly : byStatusThenName);
  }

  const list = [...groups.values()];
  if (groupBy === "status") {
    return list.sort((a, b) => statuses.position(a.status!) - statuses.position(b.status!));
  }
  return list.sort((a, b) => {
    if (a.key === "none") return 1;
    if (b.key === "none") return -1;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
}

/**
 * The active-units board, a dense dispatch table: on-duty units grouped
 * by status (in the community's order), by department, or flat, with a callsign /
 * member / department filter. Each row shows a status color rail, callsign, member
 * (with live location), department, live status + time-in-status, and current call
 * at a glance. Actions (set status, assign to a call, clear, off duty) live on
 * right-click. Members manage their own unit (`cad.units.manage`); dispatchers
 * override any.
 */
export function UnitsSurface({ access }: SurfaceProps) {
  const { toast } = useToast();
  const ws = useWorkspace();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [onDutyOpen, setOnDutyOpen] = useState(false);
  const [historyUnit, setHistoryUnit] = useState<UnitSummary | null>(null);
  const [groupBy, setGroupBy] = useState<GroupBy>("status");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim().toLowerCase());
  const statuses = useUnitStatuses();

  const units = useQuery(unitsQuery());

  const canDispatch =
    access.capabilities.canManageCalls ||
    access.capabilities.canDispatch ||
    access.capabilities.canManageFireEms;

  // The open board, for the row's "Assign to call…" submenu — already in cache
  // (the websocket writes it), so this costs nothing extra for a dispatcher.
  const calls = useQuery({ ...openCallsQuery(), enabled: canDispatch });

  const myUnit = units.data?.find((unit) => unit.membershipId === access.membershipId) ?? null;
  const canGoOnDuty =
    (access.capabilities.canManageUnits || access.capabilities.canManageFireEms) && !myUnit;

  const filtered = useMemo(() => {
    const list = units.data ?? [];
    if (!query) return list;
    return list.filter((unit) =>
      [unit.callsign, unit.memberName, unit.departmentName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    );
  }, [units.data, query]);

  const groups = useMemo(
    () => buildGroups(filtered, groupBy, statuses),
    [filtered, groupBy, statuses]
  );
  const available = units.data?.filter((unit) => unit.status === "available").length ?? 0;

  // The department column is redundant when the board is already grouped by it.
  const showDept = groupBy !== "department";
  const colCount = showDept ? 6 : 5;

  const offDuty = useMutation({
    mutationFn: (unitId: string) => api.goOffDuty(unitId),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      toast({ title: "Off duty", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const canOpenCalls = ws.canOpenSurface("dispatch-calls");

  /** Taking someone else off duty ends their session — ask first. */
  const requestOffDuty = (unit: UnitSummary) => {
    if (unit.membershipId === access.membershipId) {
      offDuty.mutate(unit.id);
      return;
    }
    confirm({
      title: `Take ${unit.callsign ?? unit.memberName} off duty?`,
      description:
        "This ends their duty session and clears them from any call they're attached to. They'll have to go back on duty themselves.",
      confirmLabel: "Take off duty",
      destructive: true,
      onConfirm: () => offDuty.mutateAsync(unit.id).then(() => undefined)
    });
  };

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {units.data ? (
          <Badge variant="neutral" title={`${statuses.get("available").label} / on duty`}>
            {available}/{units.data.length}
          </Badge>
        ) : null}
        <Select value={groupBy} onValueChange={(value) => value && setGroupBy(value as GroupBy)}>
          <SelectTrigger className="h-7 w-[6.5rem] text-xs" aria-label="Group units by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="status">By status</SelectItem>
            <SelectItem value="department">By dept</SelectItem>
            <SelectItem value="none">Flat</SelectItem>
          </SelectContent>
        </Select>
        {canGoOnDuty ? (
          <Button type="button" size="xs" onClick={() => setOnDutyOpen(true)}>
            <UserPlus aria-hidden />
            Go on duty
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="1A-12, Ridgeway, Highway Patrol…"
            className="h-8 pl-8"
            aria-label="Filter units"
          />
        </div>
      </PanelToolbar>

      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {units.isPending ? (
          <LoadingState label="Loading units…" />
        ) : units.isError ? (
          <ErrorState
            title="Couldn't load units"
            description={errorMessage(units.error)}
            onRetry={() => void units.refetch()}
          />
        ) : filtered.length === 0 ? (
          <PanelEmpty
            icon={<Radio aria-hidden />}
            title={query ? "No matching units" : "Nobody is on duty"}
            description={
              query
                ? "No on-duty unit matches that filter."
                : "Units appear here as members go on duty."
            }
            action={
              canGoOnDuty && !query ? (
                <Button size="sm" onClick={() => setOnDutyOpen(true)}>
                  <UserPlus aria-hidden />
                  Go on duty
                </Button>
              ) : undefined
            }
          />
        ) : (
          <BoardTable>
            <BoardHeader>
              <BoardHead className="w-20">Unit</BoardHead>
              <BoardHead>Member</BoardHead>
              {showDept ? <BoardHead className="w-28">Dept</BoardHead> : null}
              <BoardHead className="w-24">Status</BoardHead>
              <BoardHead className="w-12 text-right">Time</BoardHead>
              <BoardHead className="w-12">Call</BoardHead>
            </BoardHeader>
            <TableBody>
              {groups.map((group) => (
                <UnitGroupRows
                  key={group.key}
                  group={group}
                  colCount={colCount}
                  showDept={showDept}
                  access={access}
                  myMembershipId={access.membershipId}
                  openCalls={calls.data ?? []}
                  onOpenCall={canOpenCalls ? (callId) => openCallDetail(ws, access, callId) : undefined}
                  onOffDuty={requestOffDuty}
                  offDutyPendingId={offDuty.isPending ? (offDuty.variables as string) : null}
                  onHistory={setHistoryUnit}
                />
              ))}
            </TableBody>
          </BoardTable>
        )}
      </div>

      {canGoOnDuty ? (
        <GoOnDutyDialog
          access={access}
          open={onDutyOpen}
          onOpenChange={setOnDutyOpen}
          onDone={() => undefined}
        />
      ) : null}

      {historyUnit ? (
        <UnitHistoryDialog
          unit={historyUnit}
          open
          onOpenChange={(open) => !open && setHistoryUnit(null)}
        />
      ) : null}
      {confirmDialog}
    </div>
  );
}

function UnitGroupRows({
  group,
  colCount,
  showDept,
  access,
  myMembershipId,
  openCalls,
  onOpenCall,
  onOffDuty,
  offDutyPendingId,
  onHistory
}: {
  group: UnitGroup;
  colCount: number;
  showDept: boolean;
  access: CadAccess;
  myMembershipId: string;
  openCalls: Call[];
  onOpenCall?: (callId: string) => void;
  onOffDuty: (unit: UnitSummary) => void;
  offDutyPendingId: string | null;
  onHistory: (unit: UnitSummary) => void;
}) {
  const availableLabel = useUnitStatuses().get("available").label;
  return (
    <>
      {group.name !== null || group.status !== null ? (
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <BoardCell colSpan={colCount} className="py-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              {group.status !== null ? (
                <UnitStatusBadge status={group.status} />
              ) : (
                <>
                  {group.name}
                </>
              )}
              <span className="font-normal text-muted-foreground">
                {group.status !== null
                  ? `${group.units.length}`
                  : `${group.available}/${group.units.length} ${availableLabel}`}
              </span>
            </span>
          </BoardCell>
        </TableRow>
      ) : null}
      {group.units.map((unit) => (
        <UnitTableRow
          key={unit.id}
          unit={unit}
          showDept={showDept}
          access={access}
          isMine={unit.membershipId === myMembershipId}
          openCalls={openCalls}
          onOpenCall={onOpenCall}
          onOffDuty={() => onOffDuty(unit)}
          offDutyPending={offDutyPendingId === unit.id}
          onHistory={() => onHistory(unit)}
        />
      ))}
    </>
  );
}

function UnitTableRow({
  unit,
  showDept,
  access,
  isMine,
  openCalls,
  onOpenCall,
  onOffDuty,
  offDutyPending,
  onHistory
}: {
  unit: UnitSummary;
  showDept: boolean;
  access: CadAccess;
  isMine: boolean;
  openCalls: Call[];
  onOpenCall?: (callId: string) => void;
  onOffDuty: () => void;
  offDutyPending: boolean;
  onHistory: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { state, status: liveStatus } = useLiveState();
  const statuses = useUnitStatuses();

  const canDispatch =
    access.capabilities.canManageCalls ||
    access.capabilities.canDispatch ||
    access.capabilities.canManageFireEms;
  const canControl = isMine
    ? access.capabilities.canManageUnits || access.capabilities.canManageFireEms
    : canDispatch;

  const setStatus = useMutation({
    mutationFn: (next: string) => api.setUnitStatus(unit.id, { status: next }),
    onSuccess: () => invalidateDispatch(queryClient),
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  const clear = useMutation({
    mutationFn: () => api.clearUnitFromCall(unit.assignedCallId!, unit.id),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      toast({ title: "Unit cleared", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  const assign = useMutation({
    mutationFn: (callId: string) => api.assignUnit(callId, unit.id),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      toast({ title: "Unit assigned", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const livePlayer =
    liveStatus === "live" && unit.robloxUserId
      ? state?.players.find((player) => player.robloxId === unit.robloxUserId) ?? null
      : null;
  const liveWhere = livePlayer?.location
    ? [livePlayer.location.street, livePlayer.location.postal ? `P${livePlayer.location.postal}` : null]
        .filter(Boolean)
        .join(" · ")
    : null;

  // Attaching a unit to a call is the dispatcher's most frequent action; it used
  // to mean opening the call, finding the unit picker, and assigning from there.
  const assignable = openCalls.filter((call) => call.id !== unit.assignedCallId);
  const busy = setStatus.isPending || clear.isPending || assign.isPending || offDutyPending;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <TableRow
          data-busy={busy || undefined}
          className="outline-none data-[busy]:opacity-60 [[data-density=compact]_&]:text-xs"
        >
          <BoardCell
            className={`whitespace-nowrap border-l-2 font-mono font-medium ${optionEdge[statuses.get(unit.status).color]}`}
          >
            {unit.callsign ?? "—"}
          </BoardCell>
          <BoardCell className="max-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate">{unit.memberName}</span>
              {isMine ? <Badge variant="outline">You</Badge> : null}
            </span>
            {liveWhere ? (
              <span className="flex items-center gap-1 truncate text-xs text-success">
                <MapPin aria-hidden className="size-3 shrink-0" />
                {liveWhere}
              </span>
            ) : null}
          </BoardCell>
          {showDept ? (
            <BoardCell className="max-w-0">
              {unit.departmentName ? (
                <span className="flex min-w-0 items-center gap-1.5">
                  <DepartmentPlate
                    department={{
                      name: unit.departmentName,
                      shortName: unit.departmentShortName,
                      color: unit.departmentColor ?? "#4a5868"
                    }}
                  />
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">—</span>
              )}
            </BoardCell>
          ) : null}
          <BoardCell>
            <UnitStatusBadge status={unit.status} />
          </BoardCell>
          <BoardCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">
            <Elapsed since={unit.statusSince} />
          </BoardCell>
          <BoardCell className="whitespace-nowrap">
            {unit.assignedCallId && unit.assignedCallNumber !== null && onOpenCall ? (
              <button
                type="button"
                onClick={() => onOpenCall(unit.assignedCallId!)}
                className="font-mono text-xs font-medium text-primary underline-offset-2 hover:underline"
              >
                #{unit.assignedCallNumber}
              </button>
            ) : unit.assignedCallNumber !== null ? (
              <span className="font-mono text-xs text-muted-foreground">#{unit.assignedCallNumber}</span>
            ) : (
              <span className="text-xs text-muted-foreground">—</span>
            )}
          </BoardCell>
        </TableRow>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-[12rem]">
        {canControl ? (
          <>
            <ContextMenuLabel>Set status</ContextMenuLabel>
            {statuses.settable.map(({ key, label }) => (
              <ContextMenuItem
                key={key}
                disabled={key === unit.status}
                onSelect={() => setStatus.mutate(key)}
              >
                {label}
              </ContextMenuItem>
            ))}
            <ContextMenuSeparator />
          </>
        ) : null}
        {canDispatch ? (
          <ContextMenuSub>
            <ContextMenuSubTrigger>Assign to call…</ContextMenuSubTrigger>
            <ContextMenuSubContent className="max-h-72 min-w-[14rem] overflow-auto">
              {assignable.length === 0 ? (
                <ContextMenuItem disabled>No open calls to assign to</ContextMenuItem>
              ) : (
                assignable.map((call) => (
                  <ContextMenuItem key={call.id} onSelect={() => assign.mutate(call.id)}>
                    <span className="font-mono text-xs text-muted-foreground">#{call.callNumber}</span>
                    <span className="truncate">{call.type}</span>
                  </ContextMenuItem>
                ))
              )}
            </ContextMenuSubContent>
          </ContextMenuSub>
        ) : null}
        {unit.assignedCallId && unit.assignedCallNumber !== null && onOpenCall ? (
          <ContextMenuItem onSelect={() => onOpenCall(unit.assignedCallId!)}>
            Open call #{unit.assignedCallNumber}
          </ContextMenuItem>
        ) : null}
        {canDispatch && unit.assignedCallId ? (
          <ContextMenuItem onSelect={() => clear.mutate()}>Clear from call</ContextMenuItem>
        ) : null}
        <ContextMenuItem onSelect={onHistory}>Status history</ContextMenuItem>
        {canControl ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem destructive disabled={offDutyPending} onSelect={onOffDuty}>
              {offDutyPending ? "Going off duty…" : "Off duty"}
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** A unit's duty-session status trail (most recent first), loaded on open. */
function UnitHistoryDialog({
  unit,
  open,
  onOpenChange
}: {
  unit: UnitSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const history = useQuery({
    queryKey: ["cad", "units", unit.id, "history"],
    queryFn: () => api.getUnitHistory(unit.id),
    enabled: open
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{[unit.callsign, unit.memberName].filter(Boolean).join(" · ")}</DialogTitle>
          <DialogDescription>
            Status history — on duty since {new Date(unit.onDutyAt).toLocaleString()}.
          </DialogDescription>
        </DialogHeader>

        {history.isPending ? (
          <LoadingState label="Loading history…" />
        ) : history.isError ? (
          <ErrorState
            title="Couldn't load history"
            description={errorMessage(history.error)}
            onRetry={() => void history.refetch()}
          />
        ) : history.data.length === 0 ? (
          <SectionEmpty
            icon={<Radio aria-hidden />}
            title="No status changes yet"
            description="This unit hasn't changed status since going on duty."
          />
        ) : (
          <ul className="max-h-80 space-y-1.5 overflow-auto">
            {history.data.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm"
              >
                <UnitStatusBadge status={entry.status} />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{entry.note}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {new Date(entry.createdAt).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
