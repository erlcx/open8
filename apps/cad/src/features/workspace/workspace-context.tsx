import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@openten8/ui";

import {
  api,
  type CadAccess,
  type CadLayoutMode,
  type CadLayoutWindow,
  type CadWorkspaceLayout
} from "../../lib/api";
import { canSeeSurface, getSurface } from "../../lib/surfaces";

/** Workspace density — a wall board wants comfortable, a laptop wants compact. */
export type Density = "comfortable" | "compact";

/** Whether a member may enter the dispatch console (board operator or self-dispatch). */
export function canUseDispatch(access: CadAccess): boolean {
  const c = access.capabilities;
  return c.canDispatch || c.canManageCalls || c.canManageFireEms || c.canSelfDispatch;
}

/** How a window is presented. `maximized` is transient (never persisted). */
export type WindowState = "tiled" | "detached" | "maximized";

/** Control handle passed to a float's content so it can close/minimize itself. */
export interface FloatController {
  close: () => void;
  minimize: () => void;
}

/**
 * A request to open an ad-hoc floating window — the CAD's popup model: docked
 * table widgets never switch their own content; instead, opening a record's
 * detail or a create/edit form spawns one of these draggable, minimizable
 * windows *outside* the widget (like a real MDT). `render` receives a controller
 * so a form can close itself on save.
 */
export interface FloatSpec {
  /** Focuses an existing float instead of opening a duplicate (e.g. "call:123"). */
  dedupeKey?: string;
  title: string;
  icon?: ReactNode;
  w?: number;
  h?: number;
  render: (ctl: FloatController) => ReactNode;
}

export interface FloatWindow extends FloatSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minimized: boolean;
  z: number;
}

/** The grid is a coarse 12-column snap grid; geometry is stored in grid units. */
export const GRID_COLUMNS = 12;
/**
 * The grid is exactly this many rows tall and always fills the viewport — the
 * workspace is a single screen that never scrolls. Row height is derived from
 * the container so a full-height (h:12) window fills the visible area.
 */
export const GRID_ROWS = 12;
/** Default size (grid units) for a freshly-added window. */
export const DEFAULT_WINDOW = { w: 4, h: 6 } as const;
/** Minimum window size in grid units. */
export const MIN_WINDOW = { w: 2, h: 3 } as const;

/** Do two grid rectangles overlap? */
function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}

/**
 * Find a free rectangle for a new dock inside the fixed {@link GRID_ROWS}×
 * {@link GRID_COLUMNS} grid, preferring the requested size and shrinking toward
 * {@link MIN_WINDOW} until something fits. Returns `null` when the screen is full
 * (the caller refuses to add and tells the user). Only tiled windows occupy the
 * grid — detached (floating) ones are ignored.
 */
export function findFreePlacement(
  occupied: CadLayoutWindow[],
  prefW: number,
  prefH: number
): { x: number; y: number; w: number; h: number } | null {
  const tiles = occupied.filter((w) => w.state !== "detached");
  const half = (n: number, min: number) => Math.max(min, Math.round(n / 2));
  const sizes = [
    { w: prefW, h: prefH },
    { w: prefW, h: half(prefH, MIN_WINDOW.h) },
    { w: half(prefW, MIN_WINDOW.w), h: prefH },
    { w: half(prefW, MIN_WINDOW.w), h: half(prefH, MIN_WINDOW.h) },
    { w: MIN_WINDOW.w, h: MIN_WINDOW.h }
  ];
  const seen = new Set<string>();
  for (const size of sizes) {
    const key = `${size.w}x${size.h}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (let y = 0; y <= GRID_ROWS - size.h; y += 1) {
      for (let x = 0; x <= GRID_COLUMNS - size.w; x += 1) {
        const candidate = { x, y, w: size.w, h: size.h };
        if (!tiles.some((tile) => rectsOverlap(candidate, tile))) return candidate;
      }
    }
  }
  return null;
}

const activeStorageKey = (mode: CadLayoutMode) => `cad:active-layout:${mode}`;
const DENSITY_STORAGE_KEY = "cad:density";
const MODE_STORAGE_KEY = "cad:mode";

function readActiveId(mode: CadLayoutMode): string | null {
  try {
    return localStorage.getItem(activeStorageKey(mode));
  } catch {
    return null;
  }
}

function readMode(): CadLayoutMode {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === "dispatch" ? "dispatch" : "cad";
  } catch {
    return "cad";
  }
}

function readDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_STORAGE_KEY) === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

interface WorkspaceContextValue {
  /** The member's CAD access — so cross-links can open records without threading it. */
  access: CadAccess;

  // ── Mode (unit CAD vs the dispatch console) ──────────────────────────────
  mode: CadLayoutMode;
  setMode: (mode: CadLayoutMode) => void;

  // ── Layouts (for the active mode) ────────────────────────────────────────
  layouts: CadWorkspaceLayout[];
  layoutsPending: boolean;
  activeLayout: CadWorkspaceLayout | null;
  setActiveLayout: (id: string) => void;
  createLayout: (input: { name: string; iconName?: string; windows?: CadLayoutWindow[] }) => Promise<void>;
  duplicateLayout: (id: string) => Promise<void>;
  renameLayout: (id: string, patch: { name?: string; iconName?: string }) => void;
  deleteLayout: (id: string) => Promise<void>;
  resetLayout: (id: string) => void;
  reorderLayouts: (order: string[]) => void;

  // ── Active-layout window operations ──────────────────────────────────────
  /** Replace the active layout's windows (optimistic + debounced persist). */
  setWindows: (windows: CadLayoutWindow[]) => void;
  /** Add a dock, auto-fitting it into free space. Returns false (and warns) when full. */
  addWindow: (surfaceKey: string) => boolean;
  removeWindow: (surfaceKey: string) => void;
  setWindowState: (surfaceKey: string, state: WindowState) => void;

  // ── Shell modes ──────────────────────────────────────────────────────────
  editMode: boolean;
  setEditMode: (value: boolean) => void;
  density: Density;
  setDensity: (value: Density) => void;
  maximizedKey: string | null;
  setMaximized: (key: string | null) => void;

  // ── Floating windows (the popup model — detail/create windows) ───────────
  floats: FloatWindow[];
  openFloat: (spec: FloatSpec) => void;
  closeFloat: (id: string) => void;
  minimizeFloat: (id: string) => void;
  focusFloat: (id: string) => void;
  moveFloat: (id: string, x: number, y: number) => void;
  resizeFloat: (id: string, w: number, h: number) => void;

  // ── Surface-facing API (stable — consumed across every surface) ──────────
  /** Whether the member may see a surface at all — check before offering a
   *  cross-panel link, so the link isn't a dead end. */
  canOpenSurface: (key: string) => boolean;
  /** Open a surface into the active layout (adding a window if needed) and,
   *  optionally, ask it to show a specific record (a cross-panel launch).
   *  Returns false when the surface isn't available or the layout is full. */
  openSurface: (key: string, targetId?: string) => boolean;
  search: string;
  setSearch: (query: string) => void;
  targets: Record<string, string>;
  clearTarget: (key: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/**
 * Holds the CAD workspace's per-user state: the member's saved layouts (the
 * editable grid, backed by the API and shared across their devices), the active
 * layout, edit mode, density, and the transient cross-panel launch/search
 * state. Grid edits update the active layout optimistically and persist on a
 * short debounce so dragging stays smooth without a request per frame.
 */
export function WorkspaceProvider({
  access,
  children
}: {
  access: CadAccess;
  children: ReactNode;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const layoutsKey = useMemo(() => ["cad", "layouts"] as const, []);

  const layoutsQuery = useQuery({
    queryKey: layoutsKey,
    queryFn: () => api.listLayouts(),
    staleTime: 60_000
  });
  const allLayouts = layoutsQuery.data ?? [];

  const [mode, setModeState] = useState<CadLayoutMode>(() => readMode());
  const [activeLayoutId, setActiveLayoutId] = useState<string | null>(() =>
    readActiveId(readMode())
  );
  const [editMode, setEditMode] = useState(false);

  // Only the active mode's layouts appear in the bar.
  const layouts = useMemo(() => allLayouts.filter((layout) => layout.mode === mode), [allLayouts, mode]);
  const [density, setDensityState] = useState<Density>(() => readDensity());
  const [maximizedKey, setMaximized] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [targets, setTargets] = useState<Record<string, string>>({});

  // Floating detail/form windows (the popup model). Transient, not persisted.
  const [floats, setFloats] = useState<FloatWindow[]>([]);
  const floatSeq = useRef(0);

  const focusFloat = useCallback((id: string) => {
    setFloats((prev) => {
      const top = prev.reduce((max, float) => Math.max(max, float.z), 0) + 1;
      return prev.map((float) => (float.id === id ? { ...float, z: top, minimized: false } : float));
    });
  }, []);

  const openFloat = useCallback((spec: FloatSpec) => {
    setFloats((prev) => {
      if (spec.dedupeKey) {
        const existing = prev.find((float) => float.dedupeKey === spec.dedupeKey);
        if (existing) {
          const top = prev.reduce((max, float) => Math.max(max, float.z), 0) + 1;
          // Refresh the content + bring it forward.
          return prev.map((float) =>
            float.id === existing.id ? { ...float, ...spec, z: top, minimized: false } : float
          );
        }
      }
      floatSeq.current += 1;
      const seq = floatSeq.current;
      const offset = (prev.length % 6) * 28;
      const top = prev.reduce((max, float) => Math.max(max, float.z), 0) + 1;
      const next: FloatWindow = {
        ...spec,
        id: `float-${seq}`,
        x: 120 + offset,
        y: 96 + offset,
        w: spec.w ?? 560,
        h: spec.h ?? 480,
        minimized: false,
        z: top
      };
      return [...prev, next];
    });
  }, []);

  const closeFloat = useCallback((id: string) => {
    setFloats((prev) => prev.filter((float) => float.id !== id));
  }, []);

  const minimizeFloat = useCallback((id: string) => {
    setFloats((prev) => prev.map((float) => (float.id === id ? { ...float, minimized: true } : float)));
  }, []);

  const moveFloat = useCallback((id: string, x: number, y: number) => {
    setFloats((prev) => prev.map((float) => (float.id === id ? { ...float, x, y } : float)));
  }, []);

  const resizeFloat = useCallback((id: string, w: number, h: number) => {
    setFloats((prev) => prev.map((float) => (float.id === id ? { ...float, w, h } : float)));
  }, []);

  // Re-scope transient state when the community changes (provider is keyed by it).
  useEffect(() => {
    const nextMode = readMode();
    setModeState(nextMode);
    setActiveLayoutId(readActiveId(nextMode));
    setDensityState(readDensity());
    setEditMode(false);
    setMaximized(null);
    setSearch("");
    setTargets({});
    // Floats hold ids from the community we're leaving — a record float left open
    // across a switch would point at a record this community doesn't have.
    setFloats([]);
  }, []);

  // Resolve the active layout, falling back to the first available.
  const activeLayout = useMemo(() => {
    if (layouts.length === 0) return null;
    return layouts.find((layout) => layout.id === activeLayoutId) ?? layouts[0];
  }, [layouts, activeLayoutId]);

  const setActiveLayout = useCallback(
    (id: string) => {
      setActiveLayoutId(id);
      setMaximized(null);
      try {
        localStorage.setItem(activeStorageKey(mode), id);
      } catch {
        // best-effort
      }
    },
    [mode]
  );

  const setMode = useCallback(
    (next: CadLayoutMode) => {
      setModeState(next);
      setActiveLayoutId(readActiveId(next));
      setMaximized(null);
      setEditMode(false);
      try {
        localStorage.setItem(MODE_STORAGE_KEY, next);
      } catch {
        // best-effort
      }
    },
    []
  );

  const setDensity = useCallback(
    (value: Density) => {
      setDensityState(value);
      try {
        localStorage.setItem(DENSITY_STORAGE_KEY, value);
      } catch {
        // best-effort
      }
    },
    []
  );

  // ── Optimistic cache helpers ───────────────────────────────────────────────
  const writeCache = useCallback(
    (updater: (layouts: CadWorkspaceLayout[]) => CadWorkspaceLayout[]) => {
      qc.setQueryData<CadWorkspaceLayout[]>(layoutsKey, (prev) => (prev ? updater(prev) : prev));
    },
    [qc, layoutsKey]
  );

  // Debounced per-layout window persistence.
  const persistTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const persistWindows = useCallback(
    (layoutId: string, windows: CadLayoutWindow[]) => {
      const timers = persistTimers.current;
      const existing = timers.get(layoutId);
      if (existing) clearTimeout(existing);
      timers.set(
        layoutId,
        setTimeout(() => {
          timers.delete(layoutId);
          api.updateLayout(layoutId, { windows }).catch(() => {
            void qc.invalidateQueries({ queryKey: layoutsKey });
          });
        }, 500)
      );
    },
    [qc, layoutsKey]
  );

  useEffect(() => {
    const timers = persistTimers.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const setWindows = useCallback(
    (windows: CadLayoutWindow[]) => {
      if (!activeLayout) return;
      writeCache((prev) =>
        prev.map((layout) => (layout.id === activeLayout.id ? { ...layout, windows } : layout))
      );
      persistWindows(activeLayout.id, windows);
    },
    [activeLayout, writeCache, persistWindows]
  );

  const addWindow = useCallback(
    (surfaceKey: string): boolean => {
      if (!activeLayout) return false;
      // Already placed: nothing to add, but the surface is available to target.
      if (activeLayout.windows.some((w) => w.surfaceKey === surfaceKey)) return true;
      const spot = findFreePlacement(activeLayout.windows, DEFAULT_WINDOW.w, DEFAULT_WINDOW.h);
      if (!spot) {
        toast({
          title: "No room on this layout",
          description: "Close or resize a panel to make space, or open it on another layout.",
          variant: "destructive"
        });
        return false;
      }
      setWindows([...activeLayout.windows, { surfaceKey, ...spot }]);
      return true;
    },
    [activeLayout, setWindows, toast]
  );

  const removeWindow = useCallback(
    (surfaceKey: string) => {
      if (!activeLayout) return;
      setWindows(activeLayout.windows.filter((w) => w.surfaceKey !== surfaceKey));
      setMaximized((key) => (key === surfaceKey ? null : key));
    },
    [activeLayout, setWindows]
  );

  const setWindowState = useCallback(
    (surfaceKey: string, state: WindowState) => {
      if (state === "maximized") {
        setMaximized(surfaceKey);
        return;
      }
      setMaximized((key) => (key === surfaceKey ? null : key));
      if (!activeLayout) return;
      setWindows(
        activeLayout.windows.map((w) => (w.surfaceKey === surfaceKey ? { ...w, state } : w))
      );
    },
    [activeLayout, setWindows]
  );

  // ── Layout CRUD ────────────────────────────────────────────────────────────
  const createLayout = useCallback(
    async (input: { name: string; iconName?: string; windows?: CadLayoutWindow[] }) => {
      const layout = await api.createLayout({ ...input, mode });
      await qc.invalidateQueries({ queryKey: layoutsKey });
      setActiveLayout(layout.id);
    },
    [mode, qc, layoutsKey, setActiveLayout]
  );

  const duplicateLayout = useCallback(
    async (id: string) => {
      const source = layouts.find((layout) => layout.id === id);
      if (!source) return;
      const layout = await api.createLayout({
        name: `${source.name} copy`,
        mode: source.mode,
        iconName: source.iconName,
        windows: source.windows
      });
      await qc.invalidateQueries({ queryKey: layoutsKey });
      setActiveLayout(layout.id);
    },
    [layouts, qc, layoutsKey, setActiveLayout]
  );

  const renameLayout = useCallback(
    (id: string, patch: { name?: string; iconName?: string }) => {
      writeCache((prev) => prev.map((layout) => (layout.id === id ? { ...layout, ...patch } : layout)));
      api.updateLayout(id, patch).catch(() => {
        void qc.invalidateQueries({ queryKey: layoutsKey });
      });
    },
    [writeCache, qc, layoutsKey]
  );

  const deleteLayout = useCallback(
    async (id: string) => {
      await api.deleteLayout(id);
      await qc.invalidateQueries({ queryKey: layoutsKey });
      if (activeLayoutId === id) {
        const next = layouts.find((layout) => layout.id !== id);
        if (next) setActiveLayout(next.id);
      }
    },
    [qc, layoutsKey, activeLayoutId, layouts, setActiveLayout]
  );

  const resetLayout = useCallback(
    (id: string) => {
      api.updateLayout(id, { reset: true }).then(
        () => qc.invalidateQueries({ queryKey: layoutsKey }),
        () => qc.invalidateQueries({ queryKey: layoutsKey })
      );
    },
    [qc, layoutsKey]
  );

  const reorderLayouts = useCallback(
    (order: string[]) => {
      writeCache((prev) => {
        const rank = new Map(order.map((id, index) => [id, index]));
        return [...prev].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
      });
      api.reorderLayouts(order).catch(() => {
        void qc.invalidateQueries({ queryKey: layoutsKey });
      });
    },
    [writeCache, qc, layoutsKey]
  );

  // ── Cross-panel launch + search (surface-facing) ────────────────────────────
  const clearTarget = useCallback((key: string) => {
    setTargets((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const canOpenSurface = useCallback(
    (key: string) => {
      const surface = getSurface(key);
      return Boolean(surface && canSeeSurface(access, surface));
    },
    [access]
  );

  const openSurface = useCallback(
    (key: string, targetId?: string): boolean => {
      // The layout filters out windows the member can't see, so adding one they
      // can't see writes an invisible tile into their saved layout that still
      // occupies grid space. Refuse here instead — callers that offer the link
      // should be gating on `canOpenSurface` in the first place.
      if (!canOpenSurface(key)) return false;
      const placed = addWindow(key);
      setMaximized((current) => (current === key ? current : null));
      // Only deliver the cross-panel target if the surface is actually on screen
      // (addWindow already warned when the layout was full).
      if (targetId && placed) setTargets((prev) => ({ ...prev, [key]: targetId }));
      return placed;
    },
    [addWindow, canOpenSurface]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      access,
      mode,
      setMode,
      layouts,
      layoutsPending: layoutsQuery.isPending,
      activeLayout,
      setActiveLayout,
      createLayout,
      duplicateLayout,
      renameLayout,
      deleteLayout,
      resetLayout,
      reorderLayouts,
      setWindows,
      addWindow,
      removeWindow,
      setWindowState,
      editMode,
      setEditMode,
      density,
      setDensity,
      maximizedKey,
      setMaximized,
      floats,
      openFloat,
      closeFloat,
      minimizeFloat,
      focusFloat,
      moveFloat,
      resizeFloat,
      canOpenSurface,
      openSurface,
      search,
      setSearch,
      targets,
      clearTarget
    }),
    [
      access,
      mode,
      setMode,
      layouts,
      layoutsQuery.isPending,
      activeLayout,
      setActiveLayout,
      createLayout,
      duplicateLayout,
      renameLayout,
      deleteLayout,
      resetLayout,
      reorderLayouts,
      setWindows,
      addWindow,
      removeWindow,
      setWindowState,
      editMode,
      density,
      setDensity,
      maximizedKey,
      floats,
      openFloat,
      closeFloat,
      minimizeFloat,
      focusFloat,
      moveFloat,
      resizeFloat,
      canOpenSurface,
      openSurface,
      search,
      targets,
      clearTarget
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }
  return value;
}

/**
 * A surface's pending "open this record" target. Returns the target id (once)
 * and a clearer; a master/detail surface reads it in an effect to open that
 * detail when launched from the MDT results or another panel.
 */
export function useSurfaceTarget(key: string): [string | null, () => void] {
  const { targets, clearTarget } = useWorkspace();
  return [targets[key] ?? null, () => clearTarget(key)];
}
