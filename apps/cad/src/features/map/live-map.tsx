import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import {
  cn,
  DepartmentPlate,
  EmptyState,
  IconButton,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from "@open8/ui";
import type { CadMapCalibration, LivePlayer } from "@open8/types";

import type { UnitSummary } from "../../lib/api";
import { optionFill, useUnitStatuses } from "../../lib/cad-options";
import { env } from "../../lib/env";
import { paths } from "../../lib/paths";
import { unitsQuery, usePanics } from "../../lib/query";
import { incomingPlace, useBoardCalls } from "../board/board-data";
import { placeLabel, PrioritySquare } from "../dispatch/shared";
import { useLiveState, type LiveStatus } from "../live/live-state";
import { useCad } from "../shell/cad-context";

interface Size {
  width: number;
  height: number;
}

/** Zoom/pan of the fitted map box: `scale` 1 with no offset is "fit to panel". */
interface View {
  scale: number;
  x: number;
  y: number;
}

const IDENTITY_VIEW: View = { scale: 1, x: 0, y: 0 };
const MIN_SCALE = 1;
const MAX_SCALE = 8;
/** Per-click zoom factor for the buttons. */
const ZOOM_STEP = 1.5;
/** Pixels per arrow key. */
const PAN_STEP = 60;
/** Wheel-delta → zoom exponent; tuned so a trackpad flick is roughly one step. */
const ZOOM_SENSITIVITY = 0.0015;

function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** Keep the scaled map covering the fitted box, so it can't be panned into empty space. */
function clampView(view: View, fit: Size): View {
  const scale = clampScale(view.scale);
  return {
    scale,
    x: Math.min(0, Math.max(fit.width - fit.width * scale, view.x)),
    y: Math.min(0, Math.max(fit.height - fit.height * scale, view.y))
  };
}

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
  // The rendered map image's box within the panel — markers are placed against
  // this, not the panel (see `fitRect`).
  const panelRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<Size | null>(null);
  const [natural, setNatural] = useState<Size | null>(null);
  const fit = fitRect(panel, natural);

  // Zoom + pan. `view` is a transform on the fitted box: scale 1 / offset 0 is
  // the whole map fitted in the panel, and panning is clamped so the map can
  // never be dragged away from under the dispatcher.
  const [view, setView] = useState<View>(IDENTITY_VIEW);
  const viewRef = useRef(view);
  viewRef.current = view;
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const element = panelRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPanel({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A wheel listener has to be registered by hand: React's `onWheel` is passive,
  // so it can't stop the page from scrolling as you zoom.
  useEffect(() => {
    const element = panelRef.current;
    if (!element || !fit) return;
    const onWheel = (event: WheelEvent) => {
      const box = boxRef.current;
      if (!box) return;
      event.preventDefault();
      const current = viewRef.current;
      const next = clampScale(current.scale * Math.exp(-event.deltaY * ZOOM_SENSITIVITY));
      if (next === current.scale) return;
      // Keep the point under the cursor pinned while the scale changes.
      const rect = box.getBoundingClientRect();
      const pointX = (event.clientX - rect.left) / current.scale;
      const pointY = (event.clientY - rect.top) / current.scale;
      setView(
        clampView(
          {
            scale: next,
            x: current.x + pointX * (current.scale - next),
            y: current.y + pointY * (current.scale - next)
          },
          fit
        )
      );
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [fit?.width, fit?.height]);

  // Re-clamp (rather than reset) when the panel is resized: the same view stays
  // valid, it just may need to slide back into range.
  useEffect(() => {
    if (fit) setView((current) => clampView(current, fit));
  }, [fit?.width, fit?.height]);

  /** Zoom by a fixed step about the centre of the panel (the button controls). */
  const zoomBy = (factor: number) => {
    if (!fit) return;
    const current = viewRef.current;
    const next = clampScale(current.scale * factor);
    if (next === current.scale) return;
    const centreX = (fit.width / 2 - current.x) / current.scale;
    const centreY = (fit.height / 2 - current.y) / current.scale;
    setView(
      clampView(
        {
          scale: next,
          x: current.x + centreX * (current.scale - next),
          y: current.y + centreY * (current.scale - next)
        },
        fit
      )
    );
  };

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
        title: call.description || "911 call",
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

  const panBy = (x: number, y: number) => {
    if (fit) setView((current) => clampView({ ...current, x: current.x + x, y: current.y + y }, fit));
  };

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
  const plotted = players.filter((player) => player.location);

  return (
    <div
        ref={panelRef}
        role="region"
        aria-label="Map"
        tabIndex={0}
        className={cn(
          "relative flex h-full min-h-0 touch-none items-center justify-center overflow-hidden bg-muted outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          view.scale > 1 && "cursor-grab active:cursor-grabbing"
        )}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const run = {
            "+": () => zoomBy(ZOOM_STEP),
            "=": () => zoomBy(ZOOM_STEP),
            "-": () => zoomBy(1 / ZOOM_STEP),
            "0": () => setView(IDENTITY_VIEW),
            ArrowLeft: () => panBy(PAN_STEP, 0),
            ArrowRight: () => panBy(-PAN_STEP, 0),
            ArrowUp: () => panBy(0, PAN_STEP),
            ArrowDown: () => panBy(0, -PAN_STEP)
          }[event.key];
          if (!run) return;
          event.preventDefault();
          run();
        }}
        onPointerDown={(event) => {
          // Markers are their own click targets — dragging off one shouldn't pan.
          if (!fit || view.scale === 1 || (event.target as HTMLElement).closest("button")) return;
          drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || !fit || active.pointerId !== event.pointerId) return;
          const dx = event.clientX - active.x;
          const dy = event.clientY - active.y;
          active.x = event.clientX;
          active.y = event.clientY;
          setView((current) => clampView({ ...current, x: current.x + dx, y: current.y + dy }, fit));
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointerId === event.pointerId) drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onDoubleClick={() => setView(IDENTITY_VIEW)}
      >
        {/*
          Markers are placed in percentages, so they have to sit on the IMAGE, not
          the panel: a letterboxed image leaves bars that the markers would be
          spread across too, throwing every position off — badly enough that some
          land clean outside the map. This box is the image's actual rendered rect,
          so 0–100% means 0–100% of the map, and zoom/pan is one transform on it.
        */}
        <div
          ref={boxRef}
          className="relative"
          style={{
            width: fit?.width ?? "100%",
            height: fit?.height ?? "100%",
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            transformOrigin: "0 0"
          }}
        >
          <img
            src={imageUrl}
            alt=""
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0) {
                setNatural({ width: naturalWidth, height: naturalHeight });
              }
            }}
            className="absolute inset-0 h-full w-full select-none"
          />
          {natural
            ? callMarkers.map((marker) => (
                <CallDot
                  key={marker.path}
                  marker={marker}
                  {...project(marker.x, marker.z, calibration)}
                  scale={view.scale}
                  selected={selected === marker.path}
                  onOpen={() => onOpenCall(marker.path)}
                />
              ))
            : null}
          {natural
            ? plotted.map((player) => {
                const point = projectPlayer(player, calibration);
                if (!point) return null;
                const unit = unitByRoblox.get(player.robloxId);
                return unit ? (
                  <UnitDot
                    key={player.robloxId}
                    unit={unit}
                    player={player}
                    left={point.left}
                    top={point.top}
                    scale={view.scale}
                    panic={panicked.has(unit.membershipId)}
                    onOpenCall={onOpenCall}
                  />
                ) : (
                  <PlayerDot
                    key={player.robloxId}
                    player={player}
                    left={point.left}
                    top={point.top}
                    scale={view.scale}
                  />
                );
              })
            : null}
        </div>

        <div className="absolute right-2 top-2 flex flex-col gap-1">
          <IconButton
            label="Zoom in"
            size="sm"
            variant="secondary"
            disabled={view.scale >= MAX_SCALE}
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            <ZoomIn />
          </IconButton>
          <IconButton
            label="Zoom out"
            size="sm"
            variant="secondary"
            disabled={view.scale <= MIN_SCALE}
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            <ZoomOut />
          </IconButton>
          <IconButton
            label="Reset zoom"
            size="sm"
            variant="secondary"
            disabled={view.scale === MIN_SCALE}
            onClick={() => setView(IDENTITY_VIEW)}
          >
            <Maximize />
          </IconButton>
        </div>

        {status !== "live" ? (
          <MapNotice>
            {STATUS_NOTICE[status]}{" "}
            {status === "no-data" && capabilities.canManageSettings ? (
              <a href={`${env.cmsUrl}/settings/connections/game-server`} className="font-semibold underline underline-offset-4">
                Connect your game server
              </a>
            ) : null}
          </MapNotice>
        ) : plotted.length === 0 ? (
          <MapNotice>Nobody is on the map right now.</MapNotice>
        ) : null}
    </div>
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

/**
 * The rect the base map actually occupies: scaled to fit the panel, aspect ratio
 * preserved. Null until both the panel and the image have reported their size.
 */
function fitRect(panel: Size | null, natural: Size | null): Size | null {
  if (!panel || !natural || panel.width === 0 || panel.height === 0) return null;
  const scale = Math.min(panel.width / natural.width, panel.height / natural.height);
  return { width: natural.width * scale, height: natural.height * scale };
}

/**
 * Project a player's world location to a 0–100% position within the image.
 *
 * For ER:LC the "world" units are not studs about the map centre: `LocationX` /
 * `LocationZ` are pixel coordinates on PRC's official 3121×3121 map image,
 * measured from its top-left corner (+X right, +Z down). The default calibration
 * is therefore 0..3121 on both axes — verified against real telemetry, e.g.
 * (1955, 1178) resolves to postal 910 / 9101 Maple Street, which is exactly
 * where that pixel falls on the official postals map.
 */
function projectPlayer(player: LivePlayer, cal: CadMapCalibration): { left: number; top: number } | null {
  if (!player.location) return null;
  return project(player.location.x, player.location.z, cal);
}

/** World (x, z) → a 0–100% position within the base map image. */
function project(x: number, z: number, cal: CadMapCalibration): { left: number; top: number } {
  const left = ((x - cal.worldMinX) / (cal.worldMaxX - cal.worldMinX)) * 100;
  const top = ((z - cal.worldMinZ) / (cal.worldMaxZ - cal.worldMinZ)) * 100;
  return { left: clamp(left), top: clamp(top) };
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** A CAD unit on the map: status-colored marker with its callsign label. A click opens the
 *  unit's call, if it has one. */
function UnitDot({
  unit,
  player,
  left,
  top,
  scale,
  panic,
  onOpenCall
}: {
  unit: UnitSummary;
  player: LivePlayer;
  left: number;
  top: number;
  scale: number;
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
          style={{ left: `${left}%`, top: `${top}%`, transform: markerTransform(scale) }}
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
          <div className="text-muted-foreground">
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
  left,
  top,
  scale,
  selected,
  onOpen
}: {
  marker: CallMarker;
  left: number;
  top: number;
  scale: number;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`${label} ${title}`}
          aria-current={selected || undefined}
          onClick={onOpen}
          className={cn(
            "absolute flex cursor-pointer items-center justify-center rounded bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring",
            selected && "z-10 ring-2 ring-foreground"
          )}
          style={{ left: `${left}%`, top: `${top}%`, transform: markerTransform(scale) }}
        >
          {priority ? (
            <>
              <PrioritySquare priority={priority} />
              <span className="text-callsign pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 rounded bg-background/80 px-1 text-[11px] leading-tight text-foreground">
                {label}
              </span>
            </>
          ) : (
            <span className="rounded border border-warning px-1.5 text-[13px] font-bold leading-6 text-warning">
              {label}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-1 text-xs">
          <div className="font-semibold">
            {label} {title}
          </div>
          {place ? <div className="text-muted-foreground">{place}</div> : null}
          <div className="text-muted-foreground">
            {units.map((unit) => unit.callsign ?? unit.memberName).join(", ") || "No units yet"}
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The marker's reported position — the street/postal the game gives plus the raw
 * world coordinates, which are what a community checks a wrong-looking map
 * against when tuning its calibration.
 */
function LocationLine({ player }: { player: LivePlayer }) {
  const location = player.location;
  if (!location) return null;
  const place = [location.building, location.street].filter(Boolean).join(" ");
  return (
    <div className="text-muted-foreground">
      {location.postal ? `Postal ${location.postal}` : null}
      {location.postal && place ? ", " : null}
      {place}
      <span className="ml-1 tabular-nums">
        ({Math.round(location.x)}, {Math.round(location.z)})
      </span>
    </div>
  );
}

/**
 * Markers live inside the zoomed box, so they'd balloon with it — counter-scale
 * them to keep a dot a dot at every zoom level (and centre it on its position).
 */
function markerTransform(scale: number): string {
  return `translate(-50%, -50%) scale(${1 / scale})`;
}

function PlayerDot({
  player,
  left,
  top,
  scale
}: {
  player: LivePlayer;
  left: number;
  top: number;
  scale: number;
}) {
  const wanted = player.wantedLevel > 0;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={`absolute size-2.5 rounded-full ring-2 ring-background ${
            wanted ? "bg-destructive-solid" : "bg-foreground"
          }`}
          style={{ left: `${left}%`, top: `${top}%`, transform: markerTransform(scale) }}
          aria-label={player.name}
        />
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <div className="font-semibold">{player.name}</div>
          <div className="text-muted-foreground">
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
