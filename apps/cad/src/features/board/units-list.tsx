import { useRef, useState, type ReactNode } from "react";
import {
  Button,
  cn,
  DepartmentPlate,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  ErrorState,
  LoadingState
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { canRunBoard } from "../../lib/access";
import type { Call } from "../../lib/api";
import { useUnitStatuses } from "../../lib/cad-options";
import { openPart, paths } from "../../lib/paths";
import { SectionEmpty } from "../../components/section";
import { useConfirm } from "../../components/use-confirm";
import { Elapsed, UnitStatus } from "../dispatch/shared";
import { useCad } from "../shell/cad-context";
import { unitName, useBoardUnits, type BoardUnit } from "./board-data";
import { startUnitDrag, useUnitActions } from "./use-board-actions";

interface OpenMenu {
  unitId: string;
  /** Where the click was, or the row's corner for the keyboard. */
  x: number;
  y: number;
  row: HTMLElement;
}

/** Who is on duty. A click opens what can be done with a unit; dragging it to a call sends it. */
export function UnitsList({
  calls,
  selectedCall,
  onOpenCall,
  alone = false,
  switcher
}: {
  calls: Call[];
  /** The call on the screen, offered first. */
  selectedCall?: Call;
  onOpenCall: (path: string) => void;
  alone?: boolean;
  /** Takes the title's place where only one part of the board fits. */
  switcher?: ReactNode;
}) {
  const access = useCad();
  const runs = canRunBoard(access);
  const { query, groups, free, total } = useBoardUnits();
  const actions = useUnitActions();
  const statuses = useUnitStatuses();
  const { confirm, confirmDialog } = useConfirm();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  // Kept while the menu fades out.
  const lastMenu = useRef<OpenMenu | null>(null);
  if (menu) lastMenu.current = menu;

  const units = groups.flatMap((group) => group.units);
  const unit = units.find((entry) => entry.id === lastMenu.current?.unitId);
  const isActionable = (entry: BoardUnit) => actions.canControl(entry) || Boolean(entry.assignedCallId);
  const canSend = (entry: BoardUnit) => runs || actions.canControl(entry);

  return (
    <section aria-label="Units" className="flex h-full min-h-0 flex-col text-sm [container-type:inline-size]">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-3.5 pb-3.5 pt-4">
          <header className="flex min-h-9 items-center gap-3 px-2.5">
            {switcher ?? <h1 className="text-2xl font-bold leading-9">Units</h1>}
            {total > 0 ? (
              <span className="text-muted-foreground">
                {free} {statuses.get("available").label.toLowerCase()} of {total}
              </span>
            ) : null}
            {alone || switcher ? null : (
              <Button variant="ghost" size="sm" className="ml-auto" onClick={() => openPart("units")}>
                New window
              </Button>
            )}
          </header>

          {query.isPending ? (
            <LoadingState label="Loading units…" />
          ) : query.isError && !query.data ? (
            <ErrorState
              title="Couldn't load units"
              description={errorMessage(query.error)}
              onRetry={() => void query.refetch()}
            />
          ) : total === 0 ? (
            <div className="px-2.5 py-3">
              <SectionEmpty>Nobody is on duty.</SectionEmpty>
            </div>
          ) : (
            groups.map((group) =>
              group.units.length === 0 ? null : (
                <section key={group.key}>
                  <h2 className="px-2.5 pb-1 pt-2.5 text-sm font-semibold text-muted-foreground">
                    {group.label}
                  </h2>
                  <ul>
                    {group.units.map((entry) => (
                      <UnitLine
                        key={entry.id}
                        unit={entry}
                        isOwn={actions.isOwn(entry)}
                        draggable={runs}
                        menuOpen={menu?.unitId === entry.id}
                        onOpen={isActionable(entry) ? setMenu : undefined}
                      />
                    ))}
                  </ul>
                </section>
              )
            )
          )}
        </div>
      </div>

      <DropdownMenu open={Boolean(menu && unit)} onOpenChange={(open) => !open && setMenu(null)}>
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            tabIndex={-1}
            className="pointer-events-none fixed size-0"
            style={{ left: lastMenu.current?.x, top: lastMenu.current?.y }}
          />
        </DropdownMenuTrigger>
        {unit ? (
          <DropdownMenuContent
            align="start"
            className="max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-52 overflow-y-auto"
            aria-label={unitName(unit)}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              lastMenu.current?.row.focus();
            }}
          >
            {canSend(unit) && selectedCall && selectedCall.id !== unit.assignedCallId ? (
              <DropdownMenuItem onSelect={() => actions.send(unit, selectedCall.id)}>
                <span className="truncate">
                  {actions.isOwn(unit) ? "Go to" : "Send to"} #{selectedCall.callNumber} {selectedCall.type}
                </span>
              </DropdownMenuItem>
            ) : null}
            {canSend(unit) ? (
              <SendElsewhere
                calls={calls.filter((call) => call.id !== unit.assignedCallId && call.id !== selectedCall?.id)}
                label={selectedCall ? "Another call" : actions.isOwn(unit) ? "Go to a call" : "Send to a call"}
                onPick={(call) => actions.send(unit, call.id)}
              />
            ) : null}
            {unit.assignedCallId && unit.assignedCallNumber !== null ? (
              <>
                {unit.assignedCallId !== selectedCall?.id ? (
                  <DropdownMenuItem onSelect={() => onOpenCall(paths.call(unit.assignedCallNumber!))}>
                    Open #{unit.assignedCallNumber}
                  </DropdownMenuItem>
                ) : null}
                {canSend(unit) ? (
                  <DropdownMenuItem onSelect={() => actions.takeOff(unit, unit.assignedCallId!)}>
                    Take off #{unit.assignedCallNumber}
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : null}
            {actions.canControl(unit) ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Status</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={unit.status}
                  onValueChange={(status) => actions.setStatus(unit, status)}
                >
                  {statuses.settable.map(({ key, label }) => (
                    <DropdownMenuRadioItem key={key} value={key}>
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={() => confirm(actions.confirmOffDuty(unit))}>
                  {actions.isOwn(unit) ? "Go off duty" : "Take off duty"}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        ) : null}
      </DropdownMenu>
      {confirmDialog}
    </section>
  );
}

function SendElsewhere({
  calls,
  label,
  onPick
}: {
  calls: Call[];
  label: string;
  onPick: (call: Call) => void;
}) {
  if (calls.length === 0) return null;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 max-w-72 overflow-y-auto">
        {calls.map((call) => (
          <DropdownMenuItem key={call.id} onSelect={() => onPick(call)}>
            <span className="tabular-nums text-muted-foreground">#{call.callNumber}</span>
            <span className="truncate">{call.type}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function UnitLine({
  unit,
  isOwn,
  draggable,
  menuOpen,
  onOpen
}: {
  unit: BoardUnit;
  isOwn: boolean;
  draggable: boolean;
  menuOpen: boolean;
  /** Left out when there is nothing they may do with this unit. */
  onOpen?: (menu: OpenMenu) => void;
}) {
  const panic = Boolean(unit.panicSince);
  const muted = panic ? undefined : "text-muted-foreground";
  const row = (
    <>
      <span className="text-callsign truncate">{unit.callsign}</span>
      <span className="truncate">
        {unit.memberName}
        {isOwn ? <span className={muted}> (you)</span> : null}
      </span>
      <span className="hidden [@container(min-width:33rem)]:flex">
        {unit.department ? <DepartmentPlate department={unit.department} className="max-w-full" /> : null}
      </span>
      {panic ? <span className="font-bold">Panic</span> : <UnitStatus status={unit.status} className="min-w-0" />}
      <span className={cn("tabular-nums", muted)}>
        {unit.assignedCallNumber !== null ? (
          <>
            <span className="sr-only">on call </span>#{unit.assignedCallNumber}
          </>
        ) : null}
      </span>
      <Elapsed since={unit.panicSince ?? unit.statusSince} className={cn("text-callsign text-right", muted)} />
    </>
  );
  const className = cn(
    "grid min-h-8 w-full grid-cols-[3.5rem_minmax(0,1fr)_6.5rem_2rem_3.25rem] items-center gap-x-2 rounded px-2.5 py-1 text-left outline-none [@container(min-width:33rem)]:grid-cols-[4.5rem_minmax(0,1fr)_3.75rem_8rem_2.5rem_3.5rem]",
    panic && "bg-destructive-solid text-destructive-foreground"
  );

  if (!onOpen) return <li className={className}>{row}</li>;
  return (
    <li>
      {/* Not a button element: Firefox won't drag one. */}
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        draggable={draggable}
        onDragStart={(event) => startUnitDrag(event, unit)}
        onClick={(event) =>
          onOpen({ unitId: unit.id, x: event.clientX, y: event.clientY, row: event.currentTarget })
        }
        onContextMenu={(event) => {
          event.preventDefault();
          onOpen({ unitId: unit.id, x: event.clientX, y: event.clientY, row: event.currentTarget });
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          onOpen({ unitId: unit.id, x: left, y: bottom, row: event.currentTarget });
        }}
        className={cn(
          className,
          "cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !panic && (menuOpen ? "bg-accent" : "hover:bg-accent/50")
        )}
      >
        {row}
      </div>
    </li>
  );
}
