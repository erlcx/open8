import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ErrorState,
  Kbd,
  LoadingState
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { IncomingCall } from "@open8/types";

import { canRunBoard, canStartOwnCall } from "../../lib/access";
import type { Call, CallRow, UnitSummary } from "../../lib/api";
import { openPart, paths } from "../../lib/paths";
import { cadKeys } from "../../lib/query";
import { useServiceFilter } from "../../lib/service-filter";
import { useShortcuts } from "../../lib/shortcuts";
import { SectionEmpty } from "../../components/section";
import { Elapsed, PrioritySquare } from "../dispatch/shared";
import { useCad } from "../shell/cad-context";
import {
  incomingPlace,
  isWaiting,
  selectionPath,
  unitName,
  useBoardUnits,
  type BoardCalls,
  type Selection
} from "./board-data";
import { NewCallRow } from "./new-call-row";
import { droppedUnitId, isUnitDrag, useUnitActions } from "./use-board-actions";

/** How long a call may sit without a unit before its clock turns amber. */
const WAIT_WARNING_MS = 3 * 60_000;
const MAX_CHIPS = 3;

/** One row's columns: narrow has the units under the place, wide gives them their own column. */
const ROW =
  "grid grid-cols-[1.5rem_2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 [@container(min-width:34rem)]:grid-cols-[1.5rem_2.75rem_minmax(0,1fr)_12.5rem_3rem_4rem]";

/** Every open call. Picking one is following its address, given by `to`. */
export function CallsList({
  board,
  selection,
  to,
  onSelect,
  alone = false,
  switcher
}: {
  board: BoardCalls;
  selection: Selection;
  /** Turns a call's address into the one to use here. */
  to: (path: string) => string;
  onSelect: (path: string) => void;
  /** In a window of its own already. */
  alone?: boolean;
  /** Takes the title's place where only one part of the board fits. */
  switcher?: ReactNode;
}) {
  const access = useCad();
  const { groups } = useBoardUnits();
  const ownUnit = groups
    .flatMap((group) => group.units)
    .find((unit) => unit.membershipId === access.membershipId);
  // Someone on patrol starts a call as their own unit, so they need one.
  const canCreate = canRunBoard(access) || (canStartOwnCall(access) && Boolean(ownUnit));
  const [creating, setCreating] = useState(false);

  const filter = useServiceFilter();
  const incoming = board.incoming.filter(filter.wants);

  const order = [
    ...incoming.map((call) => paths.incomingCall(call.externalId)),
    ...[...board.waiting, ...board.active].map((call) => paths.call(call.callNumber))
  ];
  const selected = selectionPath(selection);

  const move = (step: 1 | -1) => {
    const index = selected ? order.indexOf(selected) : -1;
    const next = index === -1 ? (step === 1 ? 0 : order.length - 1) : index + step;
    if (order[next]) onSelect(order[next]);
  };
  useShortcuts({
    ...(canCreate ? { n: () => setCreating(true) } : {}),
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1)
  });

  // Follow the selection with the keyboard focus, unless it is at work somewhere else.
  const listRef = useRef<HTMLDivElement>(null);
  const shown = useRef(selected);
  useEffect(() => {
    if (shown.current === selected) return;
    shown.current = selected;
    const row = listRef.current?.querySelector<HTMLElement>("[aria-current=true]");
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    const focused = document.activeElement;
    if (!focused || focused === document.body || listRef.current?.contains(focused)) {
      row.focus({ preventScroll: true });
    }
  });

  return (
    <section aria-label="Calls" className="flex h-full min-h-0 flex-col text-sm [container-type:inline-size]">
      <header className="flex shrink-0 items-center gap-2 px-3.5 pb-1 pt-4">
        <div className="mr-auto pl-2.5">
          {switcher ?? <h1 className="text-2xl font-bold leading-9">Calls</h1>}
        </div>
        {alone || switcher ? null : (
          <Button variant="ghost" size="sm" onClick={() => openPart("calls")}>
            New window
          </Button>
        )}
        {canCreate ? (
          <Button onClick={() => setCreating(true)} disabled={creating}>
            New call
            <Kbd className="hidden border-primary-foreground/50 text-primary-foreground lg:inline-flex">N</Kbd>
          </Button>
        ) : null}
      </header>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-4">
        {creating ? (
          <div className="pt-2">
            <NewCallRow
              onClose={() => setCreating(false)}
              onCreated={(call: CallRow) => {
                setCreating(false);
                onSelect(paths.call(call.callNumber));
              }}
            />
          </div>
        ) : null}

        {board.query.isPending ? (
          <LoadingState label="Loading calls…" />
        ) : board.query.isError && !board.query.data ? (
          <ErrorState
            title="Couldn't load calls"
            description={errorMessage(board.query.error)}
            onRetry={() => void board.query.refetch()}
          />
        ) : (
          <>
            <CallGroup
              label="Waiting"
              count={board.waiting.length + incoming.length}
              empty="No calls waiting."
              actions={<ServiceFilter calls={board.incoming} />}
              footer={<HiddenCalls calls={board.incoming} />}
            >
              {incoming.map((call) => (
                <IncomingRow
                  key={call.externalId}
                  call={call}
                  selected={selected === paths.incomingCall(call.externalId)}
                  to={to(paths.incomingCall(call.externalId))}
                />
              ))}
              {board.waiting.map((call) => (
                <CallLine
                  key={call.id}
                  call={call}
                  selected={selected === paths.call(call.callNumber)}
                  to={to(paths.call(call.callNumber))}
                />
              ))}
            </CallGroup>
            <CallGroup label="Active" count={board.active.length} empty="No units on calls.">
              {board.active.map((call) => (
                <CallLine
                  key={call.id}
                  call={call}
                  selected={selected === paths.call(call.callNumber)}
                  to={to(paths.call(call.callNumber))}
                />
              ))}
            </CallGroup>
          </>
        )}
      </div>
    </section>
  );
}

function CallGroup({
  label,
  count,
  empty,
  actions,
  footer,
  children
}: {
  label: string;
  count: number;
  empty: string;
  /** On the heading's line. */
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="flex items-end justify-between gap-3 px-2.5 pb-1 pt-3.5">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {label} {count > 0 ? count : null}
        </h2>
        {actions}
      </div>
      {count === 0 ? (
        <div className="px-2.5 py-2">
          <SectionEmpty>{empty}</SectionEmpty>
        </div>
      ) : (
        <ul>{children}</ul>
      )}
      {footer}
    </section>
  );
}

const servicesOf = (calls: IncomingCall[]) => calls.flatMap(({ team }) => (team ? [team] : []));

/** Which services' 911 calls are listed. There is nothing to pick until a call names one. */
function ServiceFilter({ calls }: { calls: IncomingCall[] }) {
  const { services, setServices } = useServiceFilter();
  const known = [...new Set([...services, ...servicesOf(calls)])].sort();
  if (known.length === 0) return null;
  // Picking several shouldn't take opening it again for each.
  const stayOpen = (event: Event) => event.preventDefault();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" className="-my-1 -mr-2 min-w-0 font-normal text-muted-foreground">
          <span className="truncate">
            911 calls: {services.length === 0 ? "all services" : services.join(", ")}
          </span>
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuCheckboxItem
          checked={services.length === 0}
          onCheckedChange={() => setServices([])}
          onSelect={stayOpen}
        >
          All services
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {known.map((service) => (
          <DropdownMenuCheckboxItem
            key={service}
            checked={services.includes(service)}
            onCheckedChange={(on) =>
              setServices(on ? [...services, service].sort() : services.filter((name) => name !== service))
            }
            onSelect={stayOpen}
          >
            {service}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What the filter keeps off the list, so that no emergency goes missing. */
function HiddenCalls({ calls }: { calls: IncomingCall[] }) {
  const { wants, setServices } = useServiceFilter();
  const hidden = calls.filter((call) => !wants(call));
  if (hidden.length === 0) return null;
  const services = [...new Set(servicesOf(hidden))].sort();
  return (
    <p className="flex flex-wrap items-center gap-x-2 px-2.5 py-1 text-[13px] text-muted-foreground">
      {hidden.length} hidden 911 {hidden.length === 1 ? "call" : "calls"} for{" "}
      {new Intl.ListFormat("en-US").format(services)}
      <Button variant="ghost" size="xs" onClick={() => setServices([])}>
        Show {hidden.length === 1 ? "it" : "them"}
      </Button>
    </p>
  );
}

const rowClasses = (selected: boolean) =>
  cn(
    ROW,
    "min-h-14 rounded-lg px-2.5 py-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    selected ? "bg-accent" : "hover:bg-accent/50"
  );

function CallLine({ call, selected, to }: { call: Call; selected: boolean; to: string }) {
  const canSend = canRunBoard(useCad());
  const { send } = useUnitActions();
  const queryClient = useQueryClient();
  const [over, setOver] = useState(false);
  const chips = <UnitChips units={call.units} selected={selected} />;

  return (
    <li
      onDragOver={(event) => {
        if (!canSend || !isUnitDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        if (!canSend || !isUnitDrag(event)) return;
        event.preventDefault();
        const unit = queryClient
          .getQueryData<UnitSummary[]>(cadKeys.units())
          ?.find((entry) => entry.id === droppedUnitId(event));
        if (unit) send(unit, call.id);
      }}
      className={cn("rounded-lg", over && "bg-accent ring-2 ring-inset ring-ring")}
    >
      <Link
        to={to}
        aria-current={selected || undefined}
        draggable={false}
        className={rowClasses(selected)}
      >
        <PrioritySquare priority={call.priority} />
        <span className="text-sm tabular-nums text-muted-foreground">#{call.callNumber}</span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold leading-5">{call.type}</span>
          {call.location ? (
            <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
              {call.location}
            </span>
          ) : null}
          {call.units.length > 0 ? (
            <span className="mt-1 block [@container(min-width:34rem)]:hidden">{chips}</span>
          ) : null}
        </span>
        <span className="hidden min-w-0 [@container(min-width:34rem)]:block">{chips}</span>
        <PostalAndTime postal={call.postal}>
          <Elapsed
            since={call.createdAt}
            warnAfterMs={isWaiting(call) ? WAIT_WARNING_MS : undefined}
            className="text-callsign"
          />
        </PostalAndTime>
      </Link>
    </li>
  );
}

/** A 911 call made in the game, before anyone put it in the CAD. */
function IncomingRow({ call, selected, to }: { call: IncomingCall; selected: boolean; to: string }) {
  const place = incomingPlace(call);
  return (
    <li>
      <Link
        to={to}
        aria-current={selected || undefined}
        className={cn(rowClasses(selected), call.clearedAt && "text-muted-foreground")}
      >
        <span className="col-span-2">
          <span
            className={cn(
              "inline-flex rounded border px-1.5 text-[13px] font-bold leading-6",
              call.clearedAt ? "border-input" : "border-warning text-warning"
            )}
          >
            911
          </span>
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold leading-5">
            {call.description || "911 call"}
          </span>
          <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
            {call.team ? (
              <span className="text-foreground [@container(min-width:34rem)]:hidden">{call.team}, </span>
            ) : null}
            {call.clearedAt ? "Over in the game" : (place.location ?? "No place given")}
          </span>
        </span>
        <span className="hidden truncate [@container(min-width:34rem)]:block">
          {call.team ? <span className="sr-only">For </span> : null}
          {call.team}
        </span>
        <PostalAndTime postal={place.postal}>
          <Elapsed since={call.startedAt} warnAfterMs={call.clearedAt ? undefined : WAIT_WARNING_MS} className="text-callsign" />
        </PostalAndTime>
      </Link>
    </li>
  );
}

/** Two columns when there's room, one over the other when there isn't. */
function PostalAndTime({ postal, children }: { postal: string | null; children: ReactNode }) {
  return (
    <span className="grid min-w-12 text-right [@container(min-width:34rem)]:contents">
      <span className="text-callsign order-2 truncate text-muted-foreground [@container(min-width:34rem)]:order-none [@container(min-width:34rem)]:text-foreground">
        {postal ? <span className="sr-only">Postal </span> : null}
        {postal}
      </span>
      {children}
    </span>
  );
}

function UnitChips({ units, selected }: { units: UnitSummary[]; selected: boolean }) {
  return (
    <span className="flex min-w-0 gap-1.5">
      {units.slice(0, MAX_CHIPS).map((unit) => (
        <span
          key={unit.id}
          className={cn(
            "text-callsign min-w-0 truncate rounded px-1.5 text-[13px] leading-6",
            selected ? "bg-foreground/15" : "bg-secondary"
          )}
        >
          {unitName(unit)}
        </span>
      ))}
      {units.length > MAX_CHIPS ? (
        <span className="text-[13px] leading-6 text-muted-foreground">+{units.length - MAX_CHIPS}</span>
      ) : null}
    </span>
  );
}
