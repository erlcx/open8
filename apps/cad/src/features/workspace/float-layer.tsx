import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Minus, X } from "lucide-react";
import {
  IconButton,
  Panel,
  PanelContent,
  PanelHeader,
  PanelHeaderActions,
  PanelTitle
} from "@open8/ui";

import { useWorkspace, type FloatWindow } from "./workspace-context";

/**
 * The floating-window layer — the CAD's popup model. Docked table widgets never
 * swap their own content; instead they open detail/create/edit content here as
 * draggable, minimizable windows (like a real MDT). Minimized floats stay mounted but
 * hidden, so a half-filled form keeps its text; every float (open or minimized) is also listed in the
 * always-visible {@link FloatDock} taskbar at the bottom of the shell.
 */
export function FloatLayer() {
  const { floats, closeFloat, minimizeFloat, focusFloat, moveFloat, resizeFloat } = useWorkspace();
  // The frontmost float (most recently focused) — only it needs to sit at the top
  // of the float band; the rest stay just under it. See FloatView for the band.
  const topZ = floats.reduce((max, float) => (float.minimized ? max : Math.max(max, float.z)), -Infinity);

  return (
    <>
      {floats.map((float) => (
        <FloatView
          key={float.id}
          float={float}
          isTop={float.z === topZ}
          onClose={() => closeFloat(float.id)}
          onMinimize={() => minimizeFloat(float.id)}
          onFocus={() => focusFloat(float.id)}
          onMove={(x, y) => moveFloat(float.id, x, y)}
          onResize={(w, h) => resizeFloat(float.id, w, h)}
        />
      ))}
    </>
  );
}

/**
 * The permanent window dock — a persistent taskbar along the bottom of the shell
 * (a real shell row, not an overlay, so it never covers content and is always
 * visible). It lists every floating detail/form window: click an open one to
 * raise it, a minimized one to restore it, or its ✕ to close it.
 */
export function FloatDock() {
  const { floats, focusFloat, closeFloat } = useWorkspace();

  return (
    <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-t border-border bg-muted/40 px-2 scrollbar-thin">
      <span className="shrink-0 select-none pl-1 pr-0.5 text-label text-[11px]">
        Windows
      </span>
      {floats.length === 0 ? (
        <span className="truncate text-xs text-muted-foreground">
          Open a record or form and it docks here.
        </span>
      ) : (
        floats.map((float) => (
          <FloatDockChip
            key={float.id}
            float={float}
            onOpen={() => focusFloat(float.id)}
            onClose={() => closeFloat(float.id)}
          />
        ))
      )}
    </div>
  );
}

/** One taskbar chip: the window's title + a close affordance. Active when open. */
function FloatDockChip({
  float,
  onOpen,
  onClose
}: {
  float: FloatWindow;
  onOpen: () => void;
  onClose: () => void;
}) {
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center gap-1 rounded border pl-1.5 pr-0.5 text-xs transition-colors ${
        float.minimized
          ? "border-border bg-card text-muted-foreground hover:bg-accent"
          : "border-primary/50 bg-accent text-accent-foreground"
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        title={float.minimized ? `Restore ${float.title}` : `Focus ${float.title}`}
        className="inline-flex min-w-0 items-center gap-1.5 outline-none [&_svg]:size-3.5"
      >
        {float.icon}
        <span className="max-w-40 truncate">{float.title}</span>
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label={`Close ${float.title}`}
        className="rounded p-0.5 text-muted-foreground outline-none transition-colors hover:bg-background/60 hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

/** Smallest a float can be dragged down to — below this its chrome stops working. */
const MIN_FLOAT = { w: 320, h: 220 } as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function FloatView({
  float,
  isTop,
  onClose,
  onMinimize,
  onFocus,
  onMove,
  onResize
}: {
  float: FloatWindow;
  isTop: boolean;
  onClose: () => void;
  onMinimize: () => void;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onResize: (w: number, h: number) => void;
}) {
  const [pos, setPos] = useState({ x: float.x, y: float.y });
  const [size, setSize] = useState({ w: float.w, h: float.h });
  const ref = useRef<HTMLDivElement>(null);

  /** The float layer's own box — floats are positioned against it, not the page. */
  const layerBox = useCallback(() => {
    const parent = ref.current?.offsetParent as HTMLElement | null;
    return {
      width: parent?.clientWidth ?? window.innerWidth,
      height: parent?.clientHeight ?? window.innerHeight
    };
  }, []);

  // Keep the whole window inside the layer. Clamping only the top-left (as this
  // used to) lets a window be dragged off the right/bottom edge with no way back:
  // focusing it only raises its z-index, it doesn't bring it into view.
  const clampPos = useCallback(
    (x: number, y: number, w: number, h: number) => {
      const box = layerBox();
      return {
        x: clamp(x, 0, Math.max(0, box.width - w)),
        y: clamp(y, 0, Math.max(0, box.height - h))
      };
    },
    [layerBox]
  );

  // A float opens at a fixed offset, which can land past the edge on a short
  // window (or after the shell is resized around it).
  useLayoutEffect(() => {
    const box = layerBox();
    const w = Math.min(size.w, box.width);
    const h = Math.min(size.h, box.height);
    const next = clampPos(pos.x, pos.y, w, h);
    if (w !== size.w || h !== size.h) setSize({ w, h });
    if (next.x !== pos.x || next.y !== pos.y) setPos(next);
    // Only on mount: afterwards the operator owns the geometry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const beginDrag = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    onFocus();
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = pos.x;
    const originY = pos.y;
    const onPointerMove = (ev: PointerEvent) => {
      setPos(clampPos(originX + ev.clientX - startX, originY + ev.clientY - startY, size.w, size.h));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onUp);
      setPos((current) => {
        onMove(current.x, current.y);
        return current;
      });
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onUp);
  };

  const beginResize = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    onFocus();
    const startX = event.clientX;
    const startY = event.clientY;
    const originW = size.w;
    const originH = size.h;
    const box = layerBox();
    const onPointerMove = (ev: PointerEvent) => {
      setSize({
        w: clamp(originW + ev.clientX - startX, MIN_FLOAT.w, Math.max(MIN_FLOAT.w, box.width - pos.x)),
        h: clamp(originH + ev.clientY - startY, MIN_FLOAT.h, Math.max(MIN_FLOAT.h, box.height - pos.y))
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onUp);
      setSize((current) => {
        onResize(current.w, current.h);
        return current;
      });
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      ref={ref}
      className="pointer-events-auto absolute"
      hidden={float.minimized}
      // Floats live in a band BELOW the portaled overlay layer (dropdowns/selects/
      // menus render at z-50): otherwise a menu opened inside a float paints behind
      // it. The frontmost float gets the top of the band; the rest sit just under.
      style={{ left: pos.x, top: pos.y, width: size.w, height: size.h, zIndex: isTop ? 45 : 42 }}
      onPointerDownCapture={onFocus}
    >
      <Panel presentation="floating" className="h-full">
        <PanelHeader draggable onPointerDown={beginDrag}>
          <PanelTitle icon={float.icon}>{float.title}</PanelTitle>
          <PanelHeaderActions onPointerDown={(event) => event.stopPropagation()}>
            <IconButton size="xs" variant="ghost" label="Minimize" onClick={onMinimize}>
              <Minus />
            </IconButton>
            <IconButton size="xs" variant="ghost" label="Close" onClick={onClose}>
              <X />
            </IconButton>
          </PanelHeaderActions>
        </PanelHeader>
        <PanelContent padded={false}>{float.render({ close: onClose, minimize: onMinimize })}</PanelContent>
      </Panel>
      <div
        role="separator"
        aria-label={`Resize ${float.title}`}
        onPointerDown={beginResize}
        className="absolute bottom-0 right-0 size-4 cursor-se-resize touch-none"
      />
    </div>
  );
}
