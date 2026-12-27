import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Map as MapIcon, Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { Badge, EmptyState, IconButton, Tooltip, TooltipContent, TooltipTrigger } from "@open8/ui";
import type { CadMapCalibration, LivePlayer } from "@open8/types";

import { type Call, type UnitSummary } from "../../lib/api";
import { env } from "../../lib/env";
import type { SurfaceProps } from "../../lib/surfaces";
import { openCallsQuery, unitsQuery } from "../../lib/query";
import { useLiveState, type LiveStatus } from "../workspace/live-state";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { optionFill, useUnitStatuses } from "../../lib/cad-options";
import { openCallDetail } from "./calls-surface";
import { CallPriorityBadge } from "./shared";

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

/**
 * The Dispatch live map: plots in-game player positions onto the
 * community's base map image using its world→pixel calibration. The image + data
 * are complementary, never authoritative. Until a base image + calibration is
 * configured, the panel shows an honest "set up your map" state — never the
 * wrong map.
 */
export function LiveMapSurface({ access, surfaceKey }: SurfaceProps) {
  const { state, status } = useLiveState();
  const ws = useWorkspace();
  const { source, imageUrl, calibration } = access.map;
  const canOpenCalls = ws.canOpenSurface("dispatch-calls");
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
  // so it can't stop the workspace behind the panel from scrolling as you zoom.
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

  // A call converted from an in-game 911 keeps the game's call id in
  // `externalRef`, and the live 911 carries the position it was made from — so
  // those calls have a real, honest place on the map. Calls typed in by hand have
  // no coordinates and are deliberately not plotted.
  const calls = useQuery(openCallsQuery());
  const plottedCalls = useMemo(() => {
    if (status !== "live" || !state) return [] as { call: Call; x: number; z: number }[];
    const positions = new Map(
      state.incomingCalls
        .filter((incoming) => incoming.position)
        .map((incoming) => [incoming.externalId, incoming.position!] as const)
    );
    return (calls.data ?? []).flatMap((call) => {
      const position = call.externalRef ? positions.get(call.externalRef) : undefined;
      return position ? [{ call, x: position.x, z: position.z }] : [];
    });
  }, [calls.data, state, status]);

  // "Show on map" from the calls board hands this panel a call id; flash that
  // marker so the dispatcher's eye lands on it instead of hunting the map.
  const [target, clearTarget] = useSurfaceTarget(surfaceKey);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  useEffect(() => {
    if (!target) return;
    setHighlightId(target);
    clearTarget();
  }, [target, clearTarget]);
  useEffect(() => {
    if (!highlightId) return;
    const id = setTimeout(() => setHighlightId(null), 8_000);
    return () => clearTimeout(id);
  }, [highlightId]);

  if (!imageUrl || !calibration) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <EmptyState
          icon={<MapIcon aria-hidden />}
          title="Set up your map"
          description={
            source === "erlc_default"
              ? "The ER:LC maintained map is unavailable from the platform asset registry."
              : "Upload a base map image and set its coordinate calibration in the CMS (CAD settings) to plot live player positions here."
          }
        />
      </div>
    );
  }

  const players = status === "live" && state ? state.players : [];
  const plotted = players.filter((player) => player.location);

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {status === "live" ? (
          <Badge variant="success" title="Live game data · complementary">
            {plotted.length} on map
            {plottedCalls.length > 0 ? ` · ${plottedCalls.length} call${plottedCalls.length === 1 ? "" : "s"}` : ""}
          </Badge>
        ) : (
          <Badge variant="neutral" title="Live game data · complementary">
            {statusBadgeLabel(status)}
          </Badge>
        )}
      </PanelHeaderSlot>

      <div
        ref={panelRef}
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted ${
          view.scale > 1 ? "cursor-grab active:cursor-grabbing" : ""
        }`}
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
            alt="Community base map"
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
            ? plottedCalls.map(({ call, x, z }) => {
                const point = project(x, z, calibration);
                return (
                  <CallDot
                    key={call.id}
                    call={call}
                    left={point.left}
                    top={point.top}
                    scale={view.scale}
                    highlighted={highlightId === call.id}
                    onOpen={canOpenCalls ? () => openCallDetail(ws, access, call.id, call.callNumber) : undefined}
                  />
                );
              })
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
                    onOpenCall={
                      canOpenCalls ? (callId) => openCallDetail(ws, access, callId) : undefined
                    }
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
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 border-t border-warning/40 bg-warning/10 px-3 py-2 text-center text-xs text-foreground">
            <span>{statusOverlayMessage(status)}</span>
            {status === "no-data" ? (
              <a
                href={`${env.cmsUrl}/integrations`}
                className="shrink-0 font-medium text-warning underline underline-offset-2"
              >
                Connect a server
              </a>
            ) : null}
          </div>
        ) : plotted.length === 0 ? (
          <div className="absolute inset-x-0 bottom-0 bg-background/80 px-3 py-1.5 text-center text-xs text-muted-foreground">
            No players with a known position are in-game right now.
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Compact header-badge label for a non-live feed state. */
function statusBadgeLabel(status: LiveStatus): string {
  switch (status) {
    case "offline":
      return "Server offline";
    case "no-data":
      return "No game data";
    case "stale":
      return "Stale";
    case "disconnected":
      return "Reconnecting…";
    default:
      return "Connecting…";
  }
}

/** Honest bottom-overlay message for a non-live feed state. */
function statusOverlayMessage(status: LiveStatus): string {
  switch (status) {
    case "offline":
      return "Game server offline — showing the base map only.";
    case "no-data":
      // The overlay renders a link to the CMS page beside this, so the sentence
      // no longer has to describe how to get there in words.
      return "No live game data. This community has no game server connected.";
    case "stale":
      return "Live data stopped updating — showing the base map only.";
    case "disconnected":
      return "Reconnecting to the live game feed…";
    default:
      return "Connecting to the live game feed…";
  }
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

/** A CAD unit on the map: status-colored marker with its callsign label. Click
 *  jumps to the unit's current call (if any). */
function UnitDot({
  unit,
  player,
  left,
  top,
  scale,
  onOpenCall
}: {
  unit: UnitSummary;
  player: LivePlayer;
  left: number;
  top: number;
  scale: number;
  onOpenCall?: (callId: string) => void;
}) {
  const status = useUnitStatuses().get(unit.status);
  const dot = optionFill[status.color];
  const openable = Boolean(unit.assignedCallId && onOpenCall);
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
          aria-label={[unit.callsign, unit.memberName].filter(Boolean).join(" · ")}
          onClick={() => {
            if (unit.assignedCallId && onOpenCall) onOpenCall(unit.assignedCallId);
          }}
          className={`absolute size-3 rounded-full ring-2 ring-background outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            openable ? "cursor-pointer" : "cursor-default"
          } ${dot}`}
          style={{ left: `${left}%`, top: `${top}%`, transform: markerTransform(scale) }}
        >
          {/*
            The callsign hangs off the dot rather than sitting inside it: a label
            in the marker's own box would push the dot up by half the label's
            height, so every unit would plot slightly north of where it is.
          */}
          {unit.callsign ? (
            <span className="pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 rounded bg-background/80 px-1 font-mono text-[10px] font-semibold leading-tight text-foreground">
              {unit.callsign}
            </span>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <div className="font-medium">
            {[unit.callsign, unit.memberName].filter(Boolean).join(" · ")}
          </div>
          <div className="text-muted-foreground">
            {status.label}
            {unit.departmentName ? ` · ${unit.departmentName}` : ""}
            {unit.assignedCallNumber !== null ? ` · call #${unit.assignedCallNumber}` : ""}
          </div>
          <LocationLine player={player} />
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * A dispatch call plotted at the position its in-game 911 was made from. Only
 * calls converted from a live 911 have coordinates, so only those appear — a
 * hand-typed call has no honest place to sit on the map.
 */
function CallDot({
  call,
  left,
  top,
  scale,
  highlighted,
  onOpen
}: {
  call: Call;
  left: number;
  top: number;
  scale: number;
  highlighted: boolean;
  onOpen?: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`Call #${call.callNumber} — ${call.type}`}
          onClick={() => onOpen?.()}
          className={`absolute flex size-4 items-center justify-center rounded-sm border-2 border-background bg-warning text-warning-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            onOpen ? "cursor-pointer" : "cursor-default"
          }`}
          style={{ left: `${left}%`, top: `${top}%`, transform: markerTransform(scale) }}
        >
          {highlighted ? (
            <span className="absolute inline-flex size-6 animate-ping rounded-full bg-warning opacity-70" />
          ) : null}
          <span className="pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 rounded bg-background/80 px-1 font-mono text-[10px] font-semibold leading-tight text-foreground">
            #{call.callNumber}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-1 text-xs">
          <div className="flex items-center gap-1.5 font-medium">
            <span className="font-mono">#{call.callNumber}</span>
            {call.type}
            <CallPriorityBadge priority={call.priority} code />
          </div>
          {call.location || call.postal ? (
            <div className="text-muted-foreground">
              {[call.location, call.postal ? `Postal ${call.postal}` : null].filter(Boolean).join(" · ")}
            </div>
          ) : null}
          <div className="text-muted-foreground">
            {call.units.length > 0
              ? call.units.map((unit) => unit.callsign ?? unit.memberName).join(", ")
              : "Unassigned"}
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
      {location.postal && place ? " · " : null}
      {place}
      <span className="ml-1 font-mono text-[10px]">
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
            wanted ? "bg-destructive" : "bg-primary"
          }`}
          style={{ left: `${left}%`, top: `${top}%`, transform: markerTransform(scale) }}
          aria-label={player.name}
        />
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <div className="font-medium">{player.name}</div>
          <div className="text-muted-foreground">
            {player.team}
            {player.callsign ? ` · ${player.callsign}` : ""}
            {wanted ? ` · wanted ${player.wantedLevel}` : ""}
          </div>
          <LocationLine player={player} />
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
