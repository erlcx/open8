import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Car,
  ChevronRight,
  Contact,
  Fingerprint,
  Gavel,
  LogOut,
  Maximize2,
  PhoneCall,
  Plus,
  Radio,
  ReceiptText,
  Search,
  Settings2,
  Siren,
  SlidersHorizontal,
  UserPlus
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  useToast
} from "@open8/ui";

import { api, type CadAccess, type UnitSummary } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { useCallPriorities, useUnitStatuses } from "../../lib/cad-options";
import { invalidateDispatch, openCallsQuery, unitsQuery } from "../../lib/query";
import { useDebounced } from "../../lib/use-debounced";
import { canSeeSurface, surfaceRegistry } from "../../lib/surfaces";
import { GoOnDutyDialog } from "../dispatch/go-on-duty-dialog";
import { canOperateBoard, openCallDetail, openNewCall } from "../dispatch/calls-surface";
import { openCivilian } from "../records/civilians-surface";
import { openVehicle } from "../records/vehicles-surface";
import { openBolo } from "../records/bolos-surface";
import { openRecordDetail } from "../records/records-surface";
import { layoutIcon } from "./layout-icons";
import { DangerBadge } from "../records/shared";
import { useWorkspace } from "./workspace-context";

/** Which "screen" the palette is on — root, a unit's actions, or picking a call. */
type Page = { kind: "root" } | { kind: "unit"; unitId: string } | { kind: "assign"; unitId: string };

function unitLabel(unit: UnitSummary): string {
  return [unit.callsign, unit.memberName].filter(Boolean).join(", ");
}

/**
 * The global ⌘K command palette — context-aware. It searches records + live and
 * jumps to windows/layouts, and turns into a fast dispatch console: type a unit
 * callsign to drill into that unit's actions (set status, assign to a call, clear,
 * off duty). Records open as floating windows; privileged actions reuse the same
 * server gates + audit as their buttons. A responder (no dispatch capability) only
 * sees their own unit's actions — not call creation or the unit roster.
 */
export function CommandPalette({
  open,
  onOpenChange,
  access
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  access: CadAccess;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const ws = useWorkspace();
  const unitStatuses = useUnitStatuses();
  const callPriorities = useCallPriorities();
  const setWorkspaceSearch = ws.setSearch;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<Page>({ kind: "root" });
  const [onDutyOpen, setOnDutyOpen] = useState(false);
  const debounced = useDebounced(query.trim(), 200);

  const caps = access.capabilities;
  const isDispatcher = canOperateBoard(access);

  // Reset the query + page each time the palette opens.
  useEffect(() => {
    if (open) {
      setQuery("");
      setPage({ kind: "root" });
    }
  }, [open]);

  // The Top Bar's search field opens this palette, and the MDT surface reads
  // `ws.search` — so what's typed here has to reach it, or a mounted MDT panel
  // just sits there while the operator searches two feet above it.
  useEffect(() => {
    if (open && page.kind === "root" && debounced.length > 0) setWorkspaceSearch(debounced);
  }, [open, page.kind, debounced, setWorkspaceSearch]);

  // Navigating pages resets the filter so the new page's items aren't hidden by
  // the previous query (e.g. the callsign you typed to reach a unit).
  const goTo = (next: Page) => {
    setPage(next);
    setQuery("");
  };
  const goBack = () =>
    setPage((current) => (current.kind === "assign" ? { kind: "unit", unitId: current.unitId } : { kind: "root" }));

  const visibleSurfaces = useMemo(
    () => surfaceRegistry.filter((surface) => canSeeSurface(access, surface)),
    [access]
  );

  const units = useQuery({ ...unitsQuery(), enabled: open });
  const myUnit = units.data?.find((unit) => unit.membershipId === access.membershipId) ?? null;
  const onDutyUnits = useMemo(
    () => (units.data ?? []).filter((unit) => unit.status !== "off_duty"),
    [units.data]
  );

  const calls = useQuery({ ...openCallsQuery(), enabled: open && isDispatcher });

  // The palette searches records; the open board is already fetched above, so a
  // dispatcher can find a call by number, type or location here too.
  const matchingCalls = useMemo(() => {
    if (debounced.length === 0) return [];
    const needle = debounced.toLowerCase();
    return (calls.data ?? [])
      .filter((call) =>
        [`#${call.callNumber}`, String(call.callNumber), call.type, call.location, call.description]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle))
      )
      .slice(0, 8);
  }, [calls.data, debounced]);

  const search = useQuery({
    queryKey: ["cad", "search", debounced],
    queryFn: () => api.search(debounced),
    enabled: open && access.modules.mdt && debounced.length > 0 && page.kind === "root"
  });

  // Every duty mutation refreshes the board: the websocket normally pushes it,
  // but the board queries never expire on their own, so a dropped socket would
  // leave the palette offering actions against stale state.
  const refreshBoard = () => invalidateDispatch(queryClient);

  const setStatus = useMutation({
    mutationFn: (vars: { unitId: string; status: string }) =>
      api.setUnitStatus(vars.unitId, { status: vars.status }),
    onSuccess: () => {
      refreshBoard();
      toast({ title: "Status updated", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  const offDuty = useMutation({
    mutationFn: (unitId: string) => api.goOffDuty(unitId),
    onSuccess: () => {
      refreshBoard();
      toast({ title: "Off duty", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  const clearFromCall = useMutation({
    mutationFn: (vars: { unitId: string; callId: string }) =>
      api.clearUnitFromCall(vars.callId, vars.unitId),
    onSuccess: () => {
      refreshBoard();
      toast({ title: "Unit cleared", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  const assign = useMutation({
    mutationFn: (vars: { unitId: string; callId: string }) =>
      api.assignUnit(vars.callId, vars.unitId),
    onSuccess: () => {
      refreshBoard();
      toast({ title: "Unit assigned", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const openResult = (kind: string, id: string) =>
    run(() => {
      switch (kind) {
        case "civ":
          return openCivilian(ws, access, id);
        case "veh":
          return openVehicle(ws, access, id);
        case "bolo":
          return openBolo(ws, access, id);
        case "warrant":
          return openRecordDetail(ws, access, "warrant", id);
        case "citation":
          return openRecordDetail(ws, access, "citation", id);
        case "arrest":
          return openRecordDetail(ws, access, "arrest", id);
        default:
          return undefined;
      }
    });

  // The unit a drilled-in page targets; bounce to root if it went off duty / away.
  const activeUnit = page.kind === "root" ? null : units.data?.find((unit) => unit.id === page.unitId) ?? null;
  useEffect(() => {
    if (page.kind !== "root" && units.data && !activeUnit) setPage({ kind: "root" });
  }, [page, units.data, activeUnit]);

  const results = search.data;

  return (
    <>
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={
          page.kind === "assign"
            ? "Pick a call"
            : page.kind === "unit" && activeUnit
              ? `${unitLabel(activeUnit)}: pick an action`
              : "Plate, name or call"
        }
        onKeyDown={(event) => {
          // Backspace on an empty query steps back a page instead of doing nothing.
          if (event.key === "Backspace" && query === "" && page.kind !== "root") {
            event.preventDefault();
            goBack();
          }
        }}
      />
      {/* Fixed height: the item list changes with duty status, search results, and
          capabilities — a list that sizes to its contents would resize the whole
          palette under the pointer every time one of those changes. */}
      <CommandList className="h-80">
        {search.data?.bolos.length ? null : (
          <CommandEmpty>{debounced.length > 0 ? "No matches." : "Type to search."}</CommandEmpty>
        )}

        {/* ── UNIT actions (drill-in) ──────────────────────────────────────── */}
        {page.kind !== "root" && activeUnit ? (
          <>
            <CommandItem value="back" onSelect={goBack}>
              <ArrowLeft aria-hidden />
              Back
            </CommandItem>

            {page.kind === "unit" ? (
              <CommandGroup heading={`${unitLabel(activeUnit)}, ${unitStatuses.get(activeUnit.status).label.toLowerCase()}`}>
                {unitStatuses.settable.map(({ key, label }) => (
                  <CommandItem
                    key={`ustatus-${key}`}
                    value={`set status ${label}`}
                    disabled={activeUnit.status === key}
                    onSelect={() => run(() => setStatus.mutate({ unitId: activeUnit.id, status: key }))}
                  >
                    <Radio aria-hidden />
                    <span className="truncate">Set {label.toLowerCase()}</span>
                  </CommandItem>
                ))}
                {isDispatcher ? (
                  <CommandItem value="assign to call" onSelect={() => goTo({ kind: "assign", unitId: activeUnit.id })}>
                    <UserPlus aria-hidden />
                    Assign to call
                    <ChevronRight aria-hidden className="ml-auto size-4 text-muted-foreground" />
                  </CommandItem>
                ) : null}
                {isDispatcher && activeUnit.assignedCallId && activeUnit.assignedCallNumber !== null ? (
                  <CommandItem
                    value="clear from call"
                    onSelect={() =>
                      run(() => clearFromCall.mutate({ unitId: activeUnit.id, callId: activeUnit.assignedCallId! }))
                    }
                  >
                    <Plus aria-hidden className="rotate-45" />
                    <span className="truncate">
                      Clear from call #{activeUnit.assignedCallNumber}
                    </span>
                  </CommandItem>
                ) : null}
                <CommandItem value="off duty" onSelect={() => run(() => offDuty.mutate(activeUnit.id))}>
                  <LogOut aria-hidden />
                  Take off duty
                </CommandItem>
              </CommandGroup>
            ) : (
              <CommandGroup heading={`Assign ${unitLabel(activeUnit)} to`}>
                {(calls.data ?? []).length === 0 ? (
                  <CommandItem value="no calls" disabled>
                    No open calls.
                  </CommandItem>
                ) : (
                  (calls.data ?? []).map((call) => (
                    <CommandItem
                      key={`assign-${call.id}`}
                      value={`call ${call.callNumber} ${call.type} ${call.location ?? ""}`}
                      onSelect={() => run(() => assign.mutate({ unitId: activeUnit.id, callId: call.id }))}
                    >
                      <span className="tabular-nums text-muted-foreground">#{call.callNumber}</span>
                      <span className="truncate">{call.type}</span>
                      <span className="ml-auto text-muted-foreground">{callPriorities.get(call.priority).label}</span>
                    </CommandItem>
                  ))
                )}
              </CommandGroup>
            )}
          </>
        ) : (
          <>
            {/* ── Calls (the open board, matched by number / type / location) ─ */}
            {matchingCalls.length > 0 ? (
              <CommandGroup heading="Calls">
                {matchingCalls.map((call) => (
                  <CommandItem
                    key={`call-${call.id}`}
                    value={`call ${call.callNumber} ${call.type} ${call.location ?? ""}`}
                    onSelect={() =>
                      run(() =>
                        openCallDetail(ws, access, call.id, call.callNumber)
                      )
                    }
                  >
                    <PhoneCall aria-hidden />
                    <span className="shrink-0 tabular-nums text-muted-foreground">#{call.callNumber}</span>
                    <span className="truncate">{call.type}</span>
                    {call.location ? (
                      <span className="truncate text-muted-foreground">{call.location}</span>
                    ) : null}
                    <span className="ml-auto shrink-0 text-muted-foreground">
                      {callPriorities.get(call.priority).label}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}

            {/* ── Search results (open as floating windows) ─────────────────── */}
            {results ? (
              <>
                {/* forceMount keeps these first, and shown even when only the plate matched. */}
                {results.bolos.length > 0 ? (
                  <CommandGroup heading="BOLOs" forceMount>
                    {results.bolos.map((row) => (
                      <CommandItem
                        key={`bolo-${row.id}`}
                        value={`bolo ${row.title}`}
                        onSelect={() => openResult("bolo", row.id)}
                      >
                        <Siren aria-hidden />
                        <span className="truncate">{row.title}</span>
                        <span className="truncate text-muted-foreground">
                          {row.type === "person" ? row.characterName : row.vehiclePlate}
                        </span>
                        <span className="ml-auto"><DangerBadge>BOLO</DangerBadge></span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}

                {results.characters.length > 0 ? (
                  <CommandGroup heading="Civilians">
                    {results.characters.map((row) => (
                      <CommandItem
                        key={`civ-${row.id}`}
                        value={`civ ${row.displayName} ${row.ownerName ?? ""}`}
                        onSelect={() => openResult("civ", row.id)}
                      >
                        <Contact aria-hidden />
                        <span className="truncate">{row.displayName}</span>
                        {row.ownerName ? <span className="text-muted-foreground">{row.ownerName}</span> : null}
                        {row.hasBolo ? <span className="ml-auto"><DangerBadge>BOLO</DangerBadge></span> : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}

                {results.vehicles.length > 0 ? (
                  <CommandGroup heading="Vehicles">
                    {results.vehicles.map((row) => (
                      <CommandItem
                        key={`veh-${row.id}`}
                        value={`veh ${row.plate} ${row.characterName ?? ""}`}
                        onSelect={() => openResult("veh", row.id)}
                      >
                        <Car aria-hidden />
                        <span className="text-callsign">{row.plate}</span>
                        {row.characterName ? (
                          <span className="text-muted-foreground">{row.characterName}</span>
                        ) : null}
                        {row.hasBolo ? <span className="ml-auto"><DangerBadge>BOLO</DangerBadge></span> : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}

                {results.warrants.length > 0 ? (
                  <CommandGroup heading="Warrants">
                    {results.warrants.map((row) => (
                      <CommandItem
                        key={`war-${row.id}`}
                        value={`warrant ${row.characterName}`}
                        onSelect={() => openResult("warrant", row.id)}
                      >
                        <Gavel aria-hidden />
                        <span className="truncate">{row.characterName}</span>
                        {row.status === "active" ? (
                          <span className="ml-auto"><DangerBadge>Active</DangerBadge></span>
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}

                {results.citations.length > 0 ? (
                  <CommandGroup heading="Citations">
                    {results.citations.map((row) => (
                      <CommandItem
                        key={`cit-${row.id}`}
                        value={`citation ${row.characterName}`}
                        onSelect={() => openResult("citation", row.id)}
                      >
                        <ReceiptText aria-hidden />
                        <span className="truncate">{row.characterName}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}

                {results.arrests.length > 0 ? (
                  <CommandGroup heading="Arrests">
                    {results.arrests.map((row) => (
                      <CommandItem
                        key={`arr-${row.id}`}
                        value={`arrest ${row.characterName}`}
                        onSelect={() => openResult("arrest", row.id)}
                      >
                        <Fingerprint aria-hidden />
                        <span className="truncate">{row.characterName}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}
                <CommandSeparator />
              </>
            ) : null}

            {/* ── Units (dispatch console — drill into a unit's actions) ─────── */}
            {isDispatcher && onDutyUnits.length > 0 ? (
              <CommandGroup heading="Units">
                {onDutyUnits.map((unit) => (
                  <CommandItem
                    key={`unit-${unit.id}`}
                    value={`unit ${unit.callsign ?? ""} ${unit.memberName}`}
                    onSelect={() => goTo({ kind: "unit", unitId: unit.id })}
                  >
                    <Radio aria-hidden />
                    <span className="shrink-0 text-callsign">{unit.callsign}</span>
                    <span className="truncate text-muted-foreground">{unit.memberName}</span>
                    <span className="ml-auto shrink-0 text-muted-foreground">
                      {unitStatuses.get(unit.status).label}
                      {unit.assignedCallNumber !== null ? `, #${unit.assignedCallNumber}` : ""}
                    </span>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}

            {/* ── Actions ───────────────────────────────────────────────────── */}
            <CommandGroup heading="Actions">
              {debounced.length > 0 && ws.canOpenSurface("mdt") ? (
                <CommandItem
                  value={`search mdt ${debounced}`}
                  onSelect={() =>
                    run(() => {
                      ws.setSearch(debounced);
                      ws.openSurface("mdt");
                    })
                  }
                >
                  <Search aria-hidden />
                  <span className="truncate">Show all results for “{debounced}”</span>
                </CommandItem>
              ) : null}
              {isDispatcher ? (
                <CommandItem
                  value="new call create"
                  onSelect={() => run(() => openNewCall(ws, true))}
                >
                  <Plus aria-hidden />
                  New call
                </CommandItem>
              ) : null}
              {myUnit ? (
                <>
                  {unitStatuses.settable.map(({ key, label }) => (
                    <CommandItem
                      key={`my-status-${key}`}
                      value={`set my status ${label}`}
                      disabled={myUnit.status === key}
                      onSelect={() => run(() => setStatus.mutate({ unitId: myUnit.id, status: key }))}
                    >
                      <Radio aria-hidden />
                      <span className="truncate">Set me {label.toLowerCase()}</span>
                    </CommandItem>
                  ))}
                  <CommandItem value="go off duty" onSelect={() => run(() => offDuty.mutate(myUnit.id))}>
                    <LogOut aria-hidden />
                    Go off duty
                  </CommandItem>
                </>
              ) : caps.canManageUnits || caps.canManageFireEms ? (
                // Opens the dialog itself — docking the My unit panel only moved
                // the same action one more click away.
                <CommandItem value="go on duty" onSelect={() => run(() => setOnDutyOpen(true))}>
                  <Radio aria-hidden />
                  Go on duty
                </CommandItem>
              ) : null}
              <CommandItem value="toggle edit mode layout" onSelect={() => run(() => ws.setEditMode(!ws.editMode))}>
                <Settings2 aria-hidden />
                {ws.editMode ? "Stop arranging panels" : "Arrange panels"}
              </CommandItem>
              <CommandItem
                value="toggle density compact comfortable"
                onSelect={() => run(() => ws.setDensity(ws.density === "compact" ? "comfortable" : "compact"))}
              >
                <SlidersHorizontal aria-hidden />
                {ws.density === "compact" ? "Use comfortable spacing" : "Use compact spacing"}
              </CommandItem>
            </CommandGroup>

            {/* ── Windows ───────────────────────────────────────────────────── */}
            <CommandGroup heading="Open a panel">
              {visibleSurfaces.map((surface) => (
                <CommandItem
                  key={`win-${surface.key}`}
                  value={`open ${surface.title}`}
                  onSelect={() => run(() => ws.openSurface(surface.key))}
                >
                  <Maximize2 aria-hidden />
                  {surface.title}
                </CommandItem>
              ))}
            </CommandGroup>

            {/* ── Layouts ───────────────────────────────────────────────────── */}
            {ws.layouts.length > 0 ? (
              <CommandGroup heading="Switch layout">
                {ws.layouts.map((layout) => {
                  const Icon = layoutIcon(layout.iconName);
                  return (
                    <CommandItem
                      key={`layout-${layout.id}`}
                      value={`layout ${layout.name}`}
                      onSelect={() => run(() => ws.setActiveLayout(layout.id))}
                    >
                      <Icon aria-hidden />
                      {layout.name}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}
          </>
        )}
      </CommandList>
    </CommandDialog>
    {caps.canManageUnits || caps.canManageFireEms ? (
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
