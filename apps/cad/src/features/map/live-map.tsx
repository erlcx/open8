import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  cn,
  DepartmentPlate,
  EmptyState,
  GameMap,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from "@open8/ui";
import type { LivePlayer } from "@open8/types";

import type { UnitSummary } from "../../lib/api";
import { optionFill, useUnitStatuses } from "../../lib/cad-options";
import { env } from "../../lib/env";
import { paths } from "../../lib/paths";
import { unitsQuery, usePanics } from "../../lib/query";
import { incomingPlace, useBoardCalls } from "../board/board-data";
import { placeLabel, PrioritySquare } from "../dispatch/shared";
import { useLiveState, type LiveStatus } from "../live/live-state";
import { useCad } from "../shell/cad-context";

/** Whether there is a map to show: the game has to be connected and the image set up. */
export function useHasMap(): boolean {
  const { map } = useCad();
  return useLiveState().hasData && Boolean(map.imageUrl && map.calibration);
}

/** A call at the place its 911 was made. Calls typed in by hand have no coordinates. */
interface CallMarker {
  path: string;
  /** Missing until somebody puts the 911 in the CAD. */
  priority: string | null;
  label: string;
  title: string;
  place: string;
  units: UnitSummary[];
  x: number;
  z: number;
}

/**
 * Where units, other players and 911 calls are in the game, on the community's own map
 * image. `selected` is the address of the call to point out.
 */
export function LiveMap({
  selected = null,
  onOpenCall
}: {
  selected?: string | null;
  onOpenCall: (path: string) => void;
}) {
  const { state, status } = useLiveState();
  const { map, capabilities } = useCad();
  const { source, imageUrl, calibration } = map;
  // CAD units are matched to their member's live position by Roblox id, so the
  // map distinguishes on-duty units (callsign + service color) from civilians.
  const units = useQuery(unitsQuery());
  const unitByRoblox = useMemo(() => {
    const map = new Map<string, UnitSummary>();
    for (const unit of units.data ?? []) if (unit.robloxUserId) map.set(unit.robloxUserId, unit);
    return map;
  }, [units.data]);

  const { calls, incoming } = useBoardCalls();
  const callMarkers = useMemo(() => {
    if (status !== "live" || !state) return [];
    const positions = new Map(state.incomingCalls.map((call) => [call.externalId, call.position]));
    const markers: CallMarker[] = [];
    for (const call of incoming) {
      if (!call.position || call.clearedAt) continue;
      markers.push({
        path: paths.incomingCall(call.externalId),
        priority: null,
        label: "911",
        title: [call.description || "911 call", call.team && `for ${call.team}`].filter(Boolean).join(", "),
        place: placeLabel(incomingPlace(call)),
        units: [],
        ...call.position
      });
    }
    for (const call of calls) {
      const position = call.externalRef ? positions.get(call.externalRef) : undefined;
      if (!position) continue;
      markers.push({
        path: paths.call(call.callNumber),
        priority: call.priority,
        label: `#${call.callNumber}`,
        title: call.type,
        place: placeLabel(call),
        units: call.units,
        ...position
      });
    }
    return markers;
  }, [calls, incoming, state, status]);
  const panicked = new Set(usePanics().map((panic) => panic.membershipId));

  if (!imageUrl || !calibration) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <EmptyState
          title="No map yet"
          description={
            source === "erlc_default"
              ? "The ER:LC map couldn't be loaded."
              : "Add a map image under CAD settings in the CMS."
          }
        />
      </div>
    );
  }

  const players = status === "live" && state ? state.players : [];
  const plotted = players.flatMap(({ location, ...player }) =>
    location ? [{ ...player, location }] : []
  );

  return (
    <GameMap
      imageUrl={imageUrl}
      calibration={calibration}
      overlay={
        status !== "live" ? (
          <MapNotice>
            {STATUS_NOTICE[status]}{" "}
            {status === "no-data" && capabilities.canManageSettings ? (
              <a
                href={`${env.cmsUrl}/settings/connections/game-server`}
                className="font-semibold underline underline-offset-4"
              >
                Connect your game server
              </a>
            ) : null}
          </MapNotice>
        ) : plotted.length === 0 ? (
          <MapNotice>Nobody is on the map right now.</MapNotice>
        ) : null
      }
    >
      {(at) => (
        <>
          {callMarkers.map((marker) => (
            <CallDot
              key={marker.path}
              marker={marker}
              style={at(marker.x, marker.z)}
              selected={selected === marker.path}
              onOpen={() => onOpenCall(marker.path)}
            />
          ))}
          {plotted.map((player) => {
            const style = at(player.location.x, player.location.z);
            const unit = unitByRoblox.get(player.robloxId);
            return unit ? (
              <UnitDot
                key={player.robloxId}
                unit={unit}
                player={player}
                style={style}
                panic={panicked.has(unit.membershipId)}
                onOpenCall={onOpenCall}
              />
            ) : (
              <PlayerDot key={player.robloxId} player={player} style={style} />
            );
          })}
        </>
      )}
    </GameMap>
  );
}

const STATUS_NOTICE: Record<Exclude<LiveStatus, "live">, string> = {
  offline: "The game server is offline.",
  "no-data": "No game data.",
  stale: "Player positions stopped updating.",
  disconnected: "Reconnecting to the game…",
  connecting: "Connecting to the game…"
};

/** Why the map is empty, along its bottom edge. */
function MapNotice({ children }: { children: ReactNode }) {
  return (
    <p className="absolute inset-x-0 bottom-0 bg-popover px-4 py-2 text-center text-sm">{children}</p>
  );
}

/** A CAD unit on the map: status-colored marker with its callsign label. A click opens the
 *  unit's call, if it has one. */
function UnitDot({
  unit,
  player,
  style,
  panic,
  onOpenCall
}: {
  unit: UnitSummary;
  player: LivePlayer;
  style: CSSProperties;
  panic: boolean;
  onOpenCall: (path: string) => void;
}) {
  const status = useUnitStatuses().get(unit.status);
  const callNumber = unit.assignedCallNumber;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/*
          Not `disabled`: Radix tooltips never fire on a disabled button, so an
          available unit with no call would silently lose its tooltip — which is
          the only place its callsign, status and location are readable.
        */}
        <button
          type="button"
          aria-label={[unit.callsign, unit.memberName].filter(Boolean).join(" ")}
          onClick={() => {
            if (callNumber !== null) onOpenCall(paths.call(callNumber));
          }}
          className={`absolute size-3 rounded-full ring-2 ring-background outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            callNumber !== null ? "cursor-pointer" : "cursor-default"
          } ${panic ? "bg-destructive-solid" : optionFill[status.color]}`}
          style={style}
        >
          {/*
            The callsign hangs off the dot rather than sitting inside it: a label
            in the marker's own box would push the dot up by half the label's
            height, so every unit would plot slightly north of where it is.
          */}
          {unit.callsign ? (
            <span
              className={cn(
                "text-callsign pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap rounded px-1 text-[11px] leading-tight text-foreground",
                panic ? "bg-destructive-solid" : "bg-background/80"
              )}
            >
              {unit.callsign}
            </span>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            {[unit.callsign, unit.memberName].filter(Boolean).join(" ")}
            {unit.department ? <DepartmentPlate department={unit.department} /> : null}
          </div>
          <div className="opacity-80">
            {panic ? "Panic" : status.label}
            {unit.assignedCallNumber !== null ? `, call #${unit.assignedCallNumber}` : ""}
          </div>
          <LocationLine player={player} />
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

function CallDot({
  marker: { priority, label, title, place, units },
  style,
  selected,
  onOpen
}: {
  marker: CallMarker;
  style: CSSProperties;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <Tooltip>
      {/* Above its place, where the caller or a unit may be standing. */}
      <span className={cn("absolute", selected && "z-10")} style={style}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`${label} ${title}`}
            aria-current={selected || undefined}
            onClick={onOpen}
            className={cn(
              "absolute bottom-2.5 left-1/2 flex -translate-x-1/2 cursor-pointer items-center rounded bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected && "ring-2 ring-foreground"
            )}
          >
            {priority ? (
              <>
                <PrioritySquare priority={priority} />
                <span className="px-1 text-[11px] leading-tight text-callsign">{label}</span>
              </>
            ) : (
              <span className="rounded border border-warning px-1.5 text-[13px] font-bold leading-6 text-warning">
                {label}
              </span>
            )}
          </button>
        </TooltipTrigger>
      </span>
      <TooltipContent>
        <div className="space-y-1 text-xs">
          <div className="font-semibold">
            {label} {title}
          </div>
          {place ? <div className="opacity-80">{place}</div> : null}
          <div className="opacity-80">
            {units.map((unit) => unit.callsign ?? unit.memberName).join(", ") || "No units yet"}
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/** Where the game says they are. */
function LocationLine({ player }: { player: LivePlayer }) {
  const location = player.location;
  if (!location) return null;
  const place = [location.building, location.street].filter(Boolean).join(" ");
  return (
    <div className="opacity-80">
      {location.postal ? `Postal ${location.postal}` : null}
      {location.postal && place ? ", " : null}
      {place}
    </div>
  );
}

function PlayerDot({
  player,
  style
}: {
  player: LivePlayer;
  style: CSSProperties;
}) {
  const wanted = player.wantedLevel > 0;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={`absolute size-2.5 rounded-full ring-2 ring-background ${
            wanted ? "bg-destructive-solid" : "bg-foreground"
          }`}
          style={style}
          aria-label={player.name}
        />
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <div className="font-semibold">{player.name}</div>
          <div className="opacity-80">
            {player.team}
            {player.callsign ? `, ${player.callsign}` : ""}
            {wanted ? `, wanted level ${player.wantedLevel}` : ""}
          </div>
          <LocationLine player={player} />
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
