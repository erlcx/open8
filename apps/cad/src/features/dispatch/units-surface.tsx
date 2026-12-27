import { Fragment, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
  cn,
  ErrorState,
  Input,
  LoadingState,
  PanelToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useToast
} from "@open8/ui";
import { Search } from "lucide-react";

import { api, type CadAccess, type Call, type UnitSummary } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { useUnitStatuses, type OptionList } from "../../lib/cad-options";
import { formatDateTime, formatTime } from "../../lib/dates";
import { invalidateDispatch, openCallsQuery, unitsQuery } from "../../lib/query";
import { openCallDetail } from "./calls-surface";
import { useDebounced } from "../../lib/use-debounced";
import { useLiveState } from "../workspace/live-state";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty, RowList, SectionEmpty, TextLink } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useWorkspace } from "../workspace/workspace-context";
import { BoardCell, BoardGroup, BoardRow, BoardTable, WIDE_CELL } from "./board-table";
import { Elapsed, UnitStatus, useIsAlarm } from "./shared";

type GroupBy = "status" | "department" | "none";

interface UnitGroup {
  key: string;
  label: string;
  units: UnitSummary[];
}

/** Partition the units for the board. By status, what matters is who can be sent. */
function buildGroups(units: UnitSummary[], groupBy: GroupBy, statuses: OptionList): UnitGroup[] {
  const alarm = (unit: UnitSummary) => Number(statuses.get(unit.status).color === "destructive");
  const sorted = [...units].sort(
    (a, b) =>
      alarm(b) - alarm(a) ||
      statuses.position(a.status) - statuses.position(b.status) ||
      (a.callsign ?? a.memberName).localeCompare(b.callsign ?? b.memberName)
  );
  if (groupBy === "none") return [{ key: "all", label: "On duty", units: sorted }];

  if (groupBy === "status") {
    const isFree = (unit: UnitSummary) => unit.status === "available" && !unit.assignedCallId;
    return [
      { key: "free", label: statuses.get("available").label, units: sorted.filter(isFree) },
      { key: "call", label: "On a call", units: sorted.filter((unit) => unit.assignedCallId) },
      {
        key: "other",
        label: "Not on a call",
        units: sorted.filter((unit) => !isFree(unit) && !unit.assignedCallId)
      }
    ].filter((group) => group.units.length > 0);
  }

  const groups = new Map<string, UnitGroup>();
  for (const unit of sorted) {
    const key = unit.departmentId ?? "none";
    const group = groups.get(key) ?? { key, label: unit.department?.name ?? "No department", units: [] };
    group.units.push(unit);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => Number(a.key === "none") - Number(b.key === "none") || a.label.localeCompare(b.label)
  );
}

/**
 * Who is on duty: callsign, name, department, status, call and time. Actions (set status,
 * assign to a call, clear, off duty) are on right-click. Members manage their own unit
 * (`cad.units.manage`); dispatchers manage anyone's.
 */
export function UnitsSurface({ access }: SurfaceProps) {
  const { toast } = useToast();
  const ws = useWorkspace();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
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

  // The open board, for the row's "Assign to call" submenu — already in cache
  // (the websocket writes it), so this costs nothing extra for a dispatcher.
  const calls = useQuery({ ...openCallsQuery(), enabled: canDispatch });

  const filtered = useMemo(() => {
    const list = units.data ?? [];
    if (!query) return list;
    return list.filter((unit) =>
      [unit.callsign, unit.memberName, unit.department?.name, unit.department?.shortName]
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
        "They're cleared from any call they're on, and have to go back on duty themselves.",
      confirmLabel: "Take off duty",
      destructive: true,
      onConfirm: () => offDuty.mutateAsync(unit.id).then(() => undefined)
    });
  };

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {units.data && units.data.length > 0 ? (
          <span className="pr-1 text-sm text-muted-foreground">
            {available} of {units.data.length} {statuses.get("available").label.toLowerCase()}
          </span>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="1A-12"
            className="h-8 pl-8"
            aria-label="Filter units"
          />
        </div>
        <Select value={groupBy} onValueChange={(value) => value && setGroupBy(value as GroupBy)}>
          <SelectTrigger className="h-8 w-36 shrink-0" aria-label="Group units by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="status">By status</SelectItem>
            <SelectItem value="department">By department</SelectItem>
            <SelectItem value="none">No groups</SelectItem>
          </SelectContent>
        </Select>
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
            title={query ? "No matching units" : "Nobody is on duty"}
            description={query ? "Try a callsign, a name or a department." : "Units show up here once they go on duty."}
          />
        ) : (
          <BoardTable
            columns={["Callsign", "Name", ...(showDept ? ["Department"] : []), "Status", "Call", "Time"]}
          >
            {groups.map((group) => (
              <Fragment key={group.key}>
                <BoardGroup label={group.label} count={group.units.length} />
                {group.units.map((unit) => (
                  <UnitTableRow
                    key={unit.id}
                    unit={unit}
                    showDept={showDept}
                    access={access}
                    isMine={unit.membershipId === access.membershipId}
                    openCalls={calls.data ?? []}
                    onOpenCall={
                      canOpenCalls ? (callId) => openCallDetail(ws, access, callId) : undefined
                    }
                    onOffDuty={() => requestOffDuty(unit)}
                    offDutyPending={offDuty.isPending && offDuty.variables === unit.id}
                    onHistory={() => setHistoryUnit(unit)}
                  />
                ))}
              </Fragment>
            ))}
          </BoardTable>
        )}
      </div>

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
  const alarm = useIsAlarm()(unit.status);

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
    ? [livePlayer.location.street, livePlayer.location.postal ? `postal ${livePlayer.location.postal}` : null]
        .filter(Boolean)
        .join(", ")
    : null;

  // Attaching a unit to a call is the dispatcher's most frequent action; it used
  // to mean opening the call, finding the unit picker, and assigning from there.
  const assignable = openCalls.filter((call) => call.id !== unit.assignedCallId);
  const busy = setStatus.isPending || clear.isPending || assign.isPending || offDutyPending;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <BoardRow
          data-busy={busy || undefined}
          className={cn(
            "hover:bg-accent/40 data-[busy]:opacity-60",
            alarm && "bg-destructive-solid/25 hover:bg-destructive-solid/35"
          )}
        >
          <BoardCell className="text-callsign">{unit.callsign}</BoardCell>
          <BoardCell className="w-full max-w-0">
            <span className="block truncate">
              {unit.memberName}
              {isMine ? <span className="text-muted-foreground"> (you)</span> : null}
            </span>
            {liveWhere ? (
              <span className="block truncate text-[13px] text-muted-foreground">{liveWhere}</span>
            ) : null}
          </BoardCell>
          {showDept ? (
            <BoardCell className={WIDE_CELL}>
              {unit.department ? <DepartmentPlate department={unit.department} /> : null}
            </BoardCell>
          ) : null}
          <BoardCell>
            <UnitStatus status={unit.status} />
          </BoardCell>
          <BoardCell>
            {unit.assignedCallId && unit.assignedCallNumber !== null && onOpenCall ? (
              <TextLink
                onClick={() => onOpenCall(unit.assignedCallId!)}
                className="font-normal tabular-nums"
              >
                #{unit.assignedCallNumber}
              </TextLink>
            ) : unit.assignedCallNumber !== null ? (
              <span className="tabular-nums">#{unit.assignedCallNumber}</span>
            ) : null}
          </BoardCell>
          <BoardCell className="min-w-14 text-right text-muted-foreground">
            <Elapsed since={unit.statusSince} />
          </BoardCell>
        </BoardRow>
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
            <ContextMenuSubTrigger>Assign to call</ContextMenuSubTrigger>
            <ContextMenuSubContent className="max-h-72 min-w-[14rem] overflow-auto">
              {assignable.length === 0 ? (
                <ContextMenuItem disabled>No open calls</ContextMenuItem>
              ) : (
                assignable.map((call) => (
                  <ContextMenuItem key={call.id} onSelect={() => assign.mutate(call.id)}>
                    <span className="tabular-nums text-muted-foreground">#{call.callNumber}</span>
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
              {isMine ? "Go off duty" : "Take off duty"}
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
          <DialogTitle>{[unit.callsign, unit.memberName].filter(Boolean).join(" ")}</DialogTitle>
          <DialogDescription>
            On duty since {formatDateTime(unit.onDutyAt)}.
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
          <SectionEmpty>No status changes yet.</SectionEmpty>
        ) : (
          <RowList className="max-h-80 overflow-auto">
            {history.data.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-12 shrink-0 tabular-nums text-muted-foreground">
                  {formatTime(entry.createdAt)}
                </span>
                <UnitStatus status={entry.status} />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{entry.note}</span>
              </li>
            ))}
          </RowList>
        )}
      </DialogContent>
    </Dialog>
  );
}
