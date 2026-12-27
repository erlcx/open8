import { useQuery } from "@tanstack/react-query";
import { Button } from "@open8/ui";
import type { IncomingCall, LivePlayer } from "@open8/types";

import type { SurfaceProps } from "../../lib/surfaces";
import { openCallsQuery } from "../../lib/query";
import { useLiveState } from "../workspace/live-state";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty } from "../workspace/section";
import { useWorkspace } from "../workspace/workspace-context";
import { BoardCell, BoardRow, BoardTable, WIDE_CELL } from "./board-table";
import { CallForm } from "./call-form-dialog";
import { canOperateBoard } from "./calls-surface";
import { Elapsed } from "./shared";

type Workspace = ReturnType<typeof useWorkspace>;

/** Where an in-game 911 came from, as a dispatcher would read it out. */
interface CallPlace {
  /** Street/descriptor line, e.g. "Postal 218 · Park Street". */
  location: string;
  postal: string;
}

/** Who made the call, resolved against the live player list (complementary). */
interface Caller {
  name: string | null;
  /** Other players attached to the call in-game, beyond the caller. */
  others: number;
}

/**
 * Resolve a call's location from `callerPlace` — the caller's position frozen at
 * the moment the call came in. ER:LC frequently sends the coordinate array empty
 * but still names the place in `PositionDescriptor`, so that descriptor wins for
 * the street line; the postal can only come from the caller. Both are read from
 * the same frozen snapshot, so the tray and the convert form always agree, and a
 * call stays where it was made rather than following the caller across the map.
 */
function resolvePlace(call: IncomingCall): CallPlace {
  const place = call.callerPlace;
  const parts = [place?.building, place?.street].filter(Boolean);
  return {
    location: call.positionDescriptor?.trim() || parts.join(" "),
    postal: place?.postal ?? ""
  };
}

/**
 * The 911 carries the caller's Roblox id (and any players attached in-game), and
 * the live player list is already in context — so a dispatcher can see *who* is
 * calling rather than only what was reported.
 */
function resolveCaller(call: IncomingCall, players: LivePlayer[]): Caller {
  const attached = call.playerRobloxIds ?? [];
  const others = attached.filter((id) => id !== call.callerRobloxId).length;
  if (!call.callerRobloxId) return { name: null, others };
  const player = players.find((entry) => entry.robloxId === call.callerRobloxId);
  return { name: player?.name ?? null, others };
}

/** Open the new-call form, filled in from a 911, as a floating window. */
function openConvert(
  ws: Workspace,
  call: IncomingCall,
  place: CallPlace,
  caller: Caller,
  canAssignUnits: boolean
) {
  ws.openFloat({
    dedupeKey: `convert-911:${call.externalId}`,
    title: "New call from 911",
    w: 540,
    h: 580,
    render: (ctl) => (
      <CallForm
        assignUnits={canAssignUnits}
        initial={{
          type: "911 call",
          description:
            [call.description || "In-game 911 call", caller.name ? `Caller: ${caller.name}` : null]
              .filter(Boolean)
              .join(". "),
          location: place.location || undefined,
          postal: place.postal || undefined,
          externalRef: call.externalId
        }}
        onSaved={() => ctl.close()}
        onCancel={ctl.close}
      />
    )
  });
}

/**
 * The incoming-911 tray: in-game emergency calls from the shared live feed —
 * suggestions, never authoritative. A dispatcher converts one into a real CAD
 * call in a floating form (deduped by the in-game call's external id); already-
 * converted ones are marked.
 */
export function IncomingCallsSurface({ access }: SurfaceProps) {
  const ws = useWorkspace();
  const { state, status } = useLiveState();
  const canManage = canOperateBoard(access);

  const calls = useQuery({ ...openCallsQuery(), enabled: canManage });
  const convertedRefs = new Set(
    (calls.data ?? []).map((call) => call.externalRef).filter((ref): ref is string => Boolean(ref))
  );

  const live = status === "live" && state ? state : null;
  const incoming = live ? live.incomingCalls : [];
  const activeCount = incoming.filter((call) => !call.clearedAt).length;

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {activeCount > 0 ? (
          <span className="pr-1 text-sm font-semibold text-warning">{activeCount} open</span>
        ) : null}
      </PanelHeaderSlot>

      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {incoming.length === 0 ? (
          <PanelEmpty
            title={live ? "No 911 calls" : "No game data"}
            description={
              live
                ? "911 calls made in the game show up here."
                : "911 calls show up here once the game server is connected and running."
            }
          />
        ) : (
          <BoardTable columns={["Number", "Description and location", "Caller", "Time", "Add to CAD"]}>
              {incoming.map((call) => {
                const place = resolvePlace(call);
                const caller = resolveCaller(call, live?.players ?? []);
                return (
                  <IncomingRow
                    key={call.externalId}
                    call={call}
                    place={place}
                    caller={caller}
                    converted={convertedRefs.has(call.externalId)}
                    canManage={canManage}
                    onConvert={() => openConvert(ws, call, place, caller, canManage)}
                  />
                );
              })}
          </BoardTable>
        )}
      </div>
    </div>
  );
}

function IncomingRow({
  call,
  place,
  caller,
  converted,
  canManage,
  onConvert
}: {
  call: IncomingCall;
  place: CallPlace;
  caller: Caller;
  converted: boolean;
  canManage: boolean;
  onConvert: () => void;
}) {
  const cleared = Boolean(call.clearedAt);
  return (
    <BoardRow className={cleared ? "text-muted-foreground" : undefined}>
      <BoardCell className="text-muted-foreground">#{call.callNumber}</BoardCell>
      <BoardCell className="w-full max-w-0">
        <span className="block truncate font-semibold">{call.description || "911 call"}</span>
        <span className="block truncate text-[13px] text-muted-foreground">
          {[place.location, place.postal ? `postal ${place.postal}` : null]
            .filter(Boolean)
            .join(", ") || "No location"}
          {cleared ? ". Closed in the game" : ""}
        </span>
      </BoardCell>
      <BoardCell className={WIDE_CELL}>
        {caller.name}
        {caller.others > 0 ? (
          <span className="text-muted-foreground"> +{caller.others}</span>
        ) : null}
      </BoardCell>
      <BoardCell className="min-w-14 text-right">
        <Elapsed since={call.startedAt} />
      </BoardCell>
      <BoardCell className="text-right">
        {converted ? (
          <span className="text-muted-foreground">Added</span>
        ) : canManage ? (
          <Button size="xs" variant="outline" onClick={onConvert}>
            Create call
          </Button>
        ) : null}
      </BoardCell>
    </BoardRow>
  );
}
