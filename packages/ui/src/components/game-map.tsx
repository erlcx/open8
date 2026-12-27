import * as React from "react";
import type { CadMapCalibration } from "@open8/types";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";

import { cn, withImageSize } from "../lib/utils";
import { IconButton } from "./icon-button";

interface Size {
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

/** Zoom and offset of the fitted map: `scale` 1 with no offset shows all of it. */
interface View extends Point {
  scale: number;
}

const WHOLE_MAP: View = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 8;
/** Per press of a zoom button. */
const ZOOM_STEP = 1.5;
/** Pixels per arrow key. */
const PAN_STEP = 60;
/** Wheel delta to zoom, so that a flick on a trackpad is roughly one step. */
const ZOOM_SENSITIVITY = 0.0015;

/** The sizes the image service makes of a map, smallest first, and the picture itself. */
const PICTURES = [
  { size: "1024", width: 1024 },
  { size: "2048", width: 2048 },
  { size: null, width: Infinity }
];
/** How far a picture may be stretched before the next one is worth its download. */
const STRETCH = 1.25;

export interface GameMapProps {
  imageUrl: string;
  calibration: CadMapCalibration;
  /**
   * What is on the map. Give each marker the style from `at(x, z)`, which takes the game's
   * coordinates, and `className="absolute"`. Markers keep their size at every zoom.
   */
  children: (at: (x: number, z: number) => React.CSSProperties) => React.ReactNode;
  /** Lies over the map and doesn't move with it. */
  overlay?: React.ReactNode;
  className?: string;
}

/** A picture of the game's map to zoom and drag, with things at their place on it. */
export function GameMap({ imageUrl, calibration, children, overlay, className }: GameMapProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [panel, setPanel] = React.useState<Size | null>(null);
  const [view, setView] = React.useState<View>(WHOLE_MAP);
  const viewRef = React.useRef(view);
  viewRef.current = view;

  const picture = usePicture(imageUrl, panel, view.scale);
  const fit = fitInto(panel, picture);

  React.useEffect(() => {
    const element = panelRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPanel({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** Zoom by a factor, keeping what is at `point` of the panel where it is. */
  const zoomBy = (factor: number, point?: Point) => {
    if (!fit || !panel) return;
    const current = viewRef.current;
    const scale = Math.min(MAX_SCALE, Math.max(1, current.scale * factor));
    if (scale === current.scale) return;
    const at = point ?? { x: panel.width / 2, y: panel.height / 2 };
    // The fitted map sits in the middle of the panel.
    const x = at.x - (panel.width - fit.width) / 2;
    const y = at.y - (panel.height - fit.height) / 2;
    const ratio = scale / current.scale;
    show({ scale, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio });
  };
  const panBy = (x: number, y: number) =>
    show({ ...viewRef.current, x: viewRef.current.x + x, y: viewRef.current.y + y });
  const show = (next: View) => {
    if (!fit) return;
    viewRef.current = clampView(next, fit);
    setView(viewRef.current);
  };

  const pointIn = (event: { clientX: number; clientY: number }): Point => {
    const box = panelRef.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  // React listens to the wheel passively, which can't stop the page from scrolling.
  const zoomAt = React.useRef(zoomBy);
  zoomAt.current = zoomBy;
  React.useEffect(() => {
    const element = panelRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt.current(Math.exp(-event.deltaY * ZOOM_SENSITIVITY), pointIn(event));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  // The same view stays when the panel changes size. It may have to slide back into range.
  React.useEffect(() => {
    if (fit) setView((current) => clampView(current, fit));
  }, [fit?.width, fit?.height]);

  /** Fingers or the mouse button on the map: one drags, two zoom. */
  const pointers = React.useRef(new Map<number, Point>());
  const release = (event: React.PointerEvent) => void pointers.current.delete(event.pointerId);

  const keys: Record<string, () => void> = {
    "+": () => zoomBy(ZOOM_STEP),
    "=": () => zoomBy(ZOOM_STEP),
    "-": () => zoomBy(1 / ZOOM_STEP),
    "0": () => show(WHOLE_MAP),
    ArrowLeft: () => panBy(PAN_STEP, 0),
    ArrowRight: () => panBy(-PAN_STEP, 0),
    ArrowUp: () => panBy(0, PAN_STEP),
    ArrowDown: () => panBy(0, -PAN_STEP)
  };

  const at = (x: number, z: number): React.CSSProperties => ({
    ...placeOnMap(x, z, calibration),
    transform: `translate(-50%, -50%) scale(${1 / view.scale})`
  });

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label="Map"
      tabIndex={0}
      className={cn(
        "relative flex h-full min-h-0 touch-none items-center justify-center overflow-hidden bg-muted outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        view.scale > 1 && "cursor-grab active:cursor-grabbing",
        className
      )}
      onKeyDown={(event) => {
        const run = event.target === event.currentTarget ? keys[event.key] : undefined;
        if (!run) return;
        event.preventDefault();
        run();
      }}
      onPointerDown={(event) => {
        // Markers and the zoom buttons have clicks of their own.
        if ((event.target as HTMLElement).closest("button, a")) return;
        pointers.current.set(event.pointerId, pointIn(event));
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const before = pointers.current.get(event.pointerId);
        if (!before) return;
        const now = pointIn(event);
        const others = [...pointers.current].filter(([id]) => id !== event.pointerId);
        pointers.current.set(event.pointerId, now);
        if (others.length === 0) {
          panBy(now.x - before.x, now.y - before.y);
        } else if (others.length === 1) {
          const [[, other]] = others;
          const apart = (point: Point) => Math.hypot(point.x - other.x, point.y - other.y) || 1;
          zoomBy(apart(now) / apart(before), { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 });
        }
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onDoubleClick={(event) => {
        if (!(event.target as HTMLElement).closest("button, a")) show(WHOLE_MAP);
      }}
    >
      {/*
        Markers are placed in percentages of this box, so it is exactly as large as the
        picture is shown: in the bars beside a picture they would be off.
      */}
      {fit && picture ? (
        <div
          className="relative shrink-0"
          style={{
            ...fit,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            transformOrigin: "0 0"
          }}
        >
          <img
            src={picture.src}
            alt=""
            draggable={false}
            className="absolute inset-0 h-full w-full select-none"
          />
          {children(at)}
        </div>
      ) : null}

      <div className="absolute right-2 top-2 flex flex-col gap-1">
        <IconButton
          type="button"
          label="Zoom in"
          size="sm"
          variant="secondary"
          disabled={view.scale >= MAX_SCALE}
          onClick={() => zoomBy(ZOOM_STEP)}
        >
          <ZoomIn />
        </IconButton>
        <IconButton
          type="button"
          label="Zoom out"
          size="sm"
          variant="secondary"
          disabled={view.scale <= 1}
          onClick={() => zoomBy(1 / ZOOM_STEP)}
        >
          <ZoomOut />
        </IconButton>
        <IconButton
          type="button"
          label="Show the whole map"
          size="sm"
          variant="secondary"
          disabled={view.scale === 1}
          onClick={() => show(WHOLE_MAP)}
        >
          <Maximize />
        </IconButton>
      </div>
      {overlay}
    </div>
  );
}

/**
 * The game measures from the middle of its map, +X right and +Z down. The calibration says
 * where the picture's edges are. Whoever is beyond them is shown at the edge.
 */
export function placeOnMap(x: number, z: number, edges: CadMapCalibration) {
  const percent = (value: number, from: number, to: number) =>
    `${Math.min(100, Math.max(0, ((value - from) / (to - from)) * 100))}%`;
  return {
    left: percent(x, edges.worldMinX, edges.worldMaxX),
    top: percent(z, edges.worldMinZ, edges.worldMaxZ)
  };
}

/**
 * The picture that is sharp enough for how large the map is shown. It only gets sharper:
 * the last one stays until the next has loaded.
 */
function usePicture(imageUrl: string, panel: Size | null, scale: number) {
  const [loaded, setLoaded] = React.useState<(Size & { src: string; url: string; level: number }) | null>(null);
  const shown = loaded?.url === imageUrl ? loaded : null;

  const across = panel ? (fitInto(panel, shown ?? { width: 1, height: 1 })?.width ?? 0) : 0;
  const pixels = across * scale * window.devicePixelRatio;
  const level = across ? PICTURES.findIndex(({ width }) => pixels <= width * STRETCH) : -1;
  const missing = level > (shown?.level ?? -1);

  React.useEffect(() => {
    if (!missing) return;
    const { size } = PICTURES[level];
    const image = new Image();
    let wanted = true;
    image.onload = () => {
      const { naturalWidth: width, naturalHeight: height, src } = image;
      if (wanted && width && height) setLoaded({ width, height, src, url: imageUrl, level });
    };
    image.src = size ? withImageSize(imageUrl, size) : imageUrl;
    return () => {
      wanted = false;
    };
  }, [imageUrl, level, missing]);

  return shown;
}

/** As large as fits, in the same proportions. */
function fitInto(panel: Size | null, picture: Size | null): Size | null {
  if (!panel || !picture || !panel.width || !panel.height) return null;
  const scale = Math.min(panel.width / picture.width, panel.height / picture.height);
  return { width: picture.width * scale, height: picture.height * scale };
}

/** The map can't be dragged out of its box. */
function clampView({ scale, x, y }: View, fit: Size): View {
  return {
    scale,
    x: Math.min(0, Math.max(fit.width * (1 - scale), x)),
    y: Math.min(0, Math.max(fit.height * (1 - scale), y))
  };
}
