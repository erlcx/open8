import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, PhoneIncoming, Plus } from "lucide-react";
import { Badge, Button, TableBody, TableRow } from "@openten8/ui";
import type { IncomingCall, LivePlayer } from "@openten8/types";

import type { SurfaceProps } from "../../lib/surfaces";
import { openCallsQuery } from "../../lib/query";
import { useLiveState } from "../workspace/live-state";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty } from "../workspace/section";
import { useWorkspace } from "../workspace/workspace-context";
import { BoardCell, BoardHead, BoardHeader, BoardTable } from "./board-table";
import { CallForm } from "./call-form-dialog";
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

/** Open the "convert 911 → call" form as a floating window. */
function openConvert(
  ws: Workspace,
  call: IncomingCall,
  place: CallPlace,
  caller: Caller,
  canAssignUnits: boolean
) {
  ws.openFloat({
    dedupeKey: `convert-911:${call.externalId}`,
    title: `Convert 911 #${call.callNumber}`,
    icon: <PhoneIncoming />,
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
              .join(" · "),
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
  const canManage = access.capabilities.canManageCalls || access.capabilities.canDispatch;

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
        {incoming.length > 0 ? (
          <Badge variant="warning" title="Live in-game 911 calls · complementary">
            {activeCount}
          </Badge>
        ) : null}
      </PanelHeaderSlot>

      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {incoming.length === 0 ? (
          <PanelEmpty
            icon={<PhoneIncoming aria-hidden />}
            title={live ? "No 911 calls in game" : "Waiting on the game feed"}
            description={
              live
                ? "In-game 911 calls appear here the moment they're made, ready to convert into a CAD call."
                : "This tray fills from the live game feed. It's showing nothing because the feed isn't live right now."
            }
          />
        ) : (
          <BoardTable>
            <BoardHeader>
              <BoardHead className="w-12">#</BoardHead>
              <BoardHead className="w-32">Caller</BoardHead>
              <BoardHead>Description</BoardHead>
              <BoardHead className="w-40">Location</BoardHead>
              <BoardHead className="w-12 text-right">Age</BoardHead>
              <BoardHead className="w-24" />
            </BoardHeader>
            <TableBody>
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
            </TableBody>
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
    <TableRow
      className={`[[data-density=compact]_&]:text-xs ${cleared ? "text-muted-foreground" : ""}`}
    >
      <BoardCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
        #{call.callNumber}
      </BoardCell>
      <BoardCell className="max-w-0">
        <span className="block truncate text-xs">
          {caller.name ?? <span className="text-muted-foreground">Caller not in game</span>}
        </span>
        {caller.others > 0 ? (
          <span className="block text-xs text-muted-foreground">
            +{caller.others} on the call
          </span>
        ) : null}
      </BoardCell>
      <BoardCell className="max-w-0">
        <span className="block truncate">{call.description || "No description provided."}</span>
        {cleared ? (
          <span className="text-xs text-muted-foreground">Cleared in-game — still convertible</span>
        ) : null}
      </BoardCell>
      <BoardCell className="max-w-0">
        <span className="block truncate text-xs">
          {place.location || place.postal ? (
            [place.postal ? `Postal ${place.postal}` : null, place.location || null]
              .filter(Boolean)
              .join(" · ")
          ) : (
            <span className="text-muted-foreground">Location not reported</span>
          )}
        </span>
      </BoardCell>
      <BoardCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">
        <Elapsed since={call.startedAt} />
      </BoardCell>
      <BoardCell className="text-right">
        {converted ? (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 aria-hidden className="size-3" />
            Added
          </Badge>
        ) : canManage ? (
          <Button size="xs" variant="outline" onClick={onConvert}>
            <Plus aria-hidden />
            Convert
          </Button>
        ) : null}
      </BoardCell>
    </TableRow>
  );
}
