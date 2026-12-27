import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from "react";

import type { CadLayoutWindow } from "../../lib/api";
import { GRID_COLUMNS, GRID_ROWS, MIN_WINDOW } from "./workspace-context";

/** Pixel geometry of a placed window, derived from its grid rectangle. */
interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface GridProps {
  windows: CadLayoutWindow[];
  editMode: boolean;
  /** Gutter between cells in px. */
  gap: number;
  onChange: (windows: CadLayoutWindow[]) => void;
  /** A window's human title, for the resize handle's accessible name. */
  titleFor: (win: CadLayoutWindow) => string;
  /** Render a window's chrome + content. `onMovePointerDown` starts a move drag. */
  renderWindow: (
    win: CadLayoutWindow,
    opts: { editMode: boolean; onMovePointerDown: (event: ReactPointerEvent) => void }
  ) => ReactNode;
}

/** Do two grid rectangles overlap? (Used to prevent collisions — no auto-compaction.) */
function overlaps(a: CadLayoutWindow, b: CadLayoutWindow): boolean {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}

function collidesWithAny(candidate: CadLayoutWindow, others: CadLayoutWindow[]): boolean {
  return others.some((other) => other.surfaceKey !== candidate.surfaceKey && overlaps(candidate, other));
}

type Drag =
  | { kind: "move"; key: string; startX: number; startY: number; origin: CadLayoutWindow }
  | { kind: "resize"; key: string; startX: number; startY: number; origin: CadLayoutWindow };

/**
 * The free-form snap-grid workspace (grandMA3-style): windows are tiles placed
 * on a fixed {@link GRID_COLUMNS}×{@link GRID_ROWS} grid that always fills the
 * viewport — the workspace is one screen and never scrolls. Row height is derived
 * from the container so a full-height window fills the visible area. In edit mode
 * a window's header drags it and its bottom-right handle resizes it; placement
 * snaps to grid units, collisions are prevented, and windows can't leave the grid.
 * Outside edit mode the grid is locked and content is interactive.
 */
export function WorkspaceGrid({ windows, editMode, gap, onChange, titleFor, renderWindow }: GridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [drag, setDrag] = useState<Drag | null>(null);
  // The window being dragged, shown at its live (unsnapped-to-commit) position.
  const [preview, setPreview] = useState<CadLayoutWindow | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const colWidth = size.width > 0 ? (size.width - gap * (GRID_COLUMNS - 1)) / GRID_COLUMNS : 0;
  // Row height fills the viewport: GRID_ROWS rows + gutters exactly span the height.
  const rowHeight = size.height > 0 ? Math.max(1, (size.height - gap * (GRID_ROWS - 1)) / GRID_ROWS) : 0;
  const cellW = colWidth + gap;
  const cellH = rowHeight + gap;

  const boxOf = useCallback(
    (win: CadLayoutWindow): Box => ({
      left: win.x * cellW,
      top: win.y * cellH,
      width: win.w * colWidth + (win.w - 1) * gap,
      height: win.h * rowHeight + (win.h - 1) * gap
    }),
    [cellW, cellH, colWidth, rowHeight, gap]
  );

  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  useEffect(() => {
    if (!drag) return;

    const onMove = (event: PointerEvent) => {
      const current = dragRef.current;
      if (!current || cellW === 0) return;
      const dxCells = Math.round((event.clientX - current.startX) / cellW);
      const dyCells = Math.round((event.clientY - current.startY) / cellH);
      const origin = current.origin;
      const others = windows.filter((w) => w.surfaceKey !== current.key);

      let candidate: CadLayoutWindow;
      if (current.kind === "move") {
        const x = Math.max(0, Math.min(GRID_COLUMNS - origin.w, origin.x + dxCells));
        const y = Math.max(0, Math.min(GRID_ROWS - origin.h, origin.y + dyCells));
        candidate = { ...origin, x, y };
      } else {
        const w = Math.max(MIN_WINDOW.w, Math.min(GRID_COLUMNS - origin.x, origin.w + dxCells));
        const h = Math.max(MIN_WINDOW.h, Math.min(GRID_ROWS - origin.y, origin.h + dyCells));
        candidate = { ...origin, w, h };
      }
      if (!collidesWithAny(candidate, others)) {
        setPreview(candidate);
      }
    };

    const onUp = () => {
      const current = dragRef.current;
      const committed = preview;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDrag(null);
      setPreview(null);
      if (current && committed) {
        onChange(windows.map((w) => (w.surfaceKey === current.key ? committed : w)));
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // preview is read in onUp via closure refresh each render; drag identity drives re-arm.
  }, [drag, preview, windows, cellW, cellH, onChange]);

  const beginMove = useCallback(
    (event: ReactPointerEvent, win: CadLayoutWindow) => {
      if (!editMode || event.button !== 0) return;
      event.preventDefault();
      setDrag({ kind: "move", key: win.surfaceKey, startX: event.clientX, startY: event.clientY, origin: win });
      setPreview(win);
    },
    [editMode]
  );

  const beginResize = useCallback(
    (event: ReactPointerEvent, win: CadLayoutWindow) => {
      if (!editMode || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      setDrag({ kind: "resize", key: win.surfaceKey, startX: event.clientX, startY: event.clientY, origin: win });
      setPreview(win);
    },
    [editMode]
  );

  // The grid is a fixed GRID_ROWS×GRID_COLUMNS surface that exactly fills its
  // container — it never scrolls. Windows are clamped into bounds so stale or
  // oversized geometry can't spill past the visible area.
  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <div className="relative h-full w-full">
        {editMode ? <GridBackdrop cellW={cellW} cellH={cellH} /> : null}
        {windows.map((win) => {
          const raw = preview && preview.surfaceKey === win.surfaceKey ? preview : win;
          const clampedY = Math.max(0, Math.min(GRID_ROWS - 1, raw.y));
          const shown: CadLayoutWindow = {
            ...raw,
            y: clampedY,
            h: Math.max(MIN_WINDOW.h, Math.min(GRID_ROWS - clampedY, raw.h))
          };
          const box = boxOf(shown);
          const isDragging = drag?.key === win.surfaceKey;
          return (
            <div
              key={win.surfaceKey}
              className={`absolute ${isDragging ? "z-30 opacity-90" : "z-10"} ${
                drag && !isDragging ? "pointer-events-none" : ""
              }`}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            >
              {renderWindow(win, {
                editMode,
                onMovePointerDown: (event) => beginMove(event, win)
              })}
              {editMode ? (
                <div
                  role="separator"
                  aria-label={`Resize ${titleFor(win)} window`}
                  onPointerDown={(event) => beginResize(event, win)}
                  className="absolute -bottom-1 -right-1 z-20 size-4 cursor-se-resize touch-none rounded-br border-b-2 border-r-2 border-primary/60 bg-background/60"
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Faint grid-cell overlay shown only in edit mode. */
function GridBackdrop({ cellW, cellH }: { cellW: number; cellH: number }) {
  if (cellW <= 0) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 opacity-[0.15]"
      style={{
        backgroundImage:
          "linear-gradient(to right, hsl(var(--primary)) 1px, transparent 1px), linear-gradient(to bottom, hsl(var(--primary)) 1px, transparent 1px)",
        backgroundSize: `${cellW}px ${cellH}px`,
        backgroundPosition: `0 0`
      }}
    />
  );
}
