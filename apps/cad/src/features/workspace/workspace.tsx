import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from "react";
import {
  Check,
  MoreVertical,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal
} from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FieldLabel,
  IconButton,
  Input,
  Kbd,
  LoadingState,
  PanelToolbar,
  SegmentedControl,
  SegmentedControlItem,
  useToast
} from "@open8/ui";

import { CadTopBar } from "../../components/cad-top-bar";
import type { CadAccess, CadDispatchSnapshot, CadLayoutMode, CadLayoutWindow, CadWorkspaceLayout } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { CadOptionsProvider } from "../../lib/cad-options";
import { canSeeSurface, surfaceRegistry, type SurfaceDefinition } from "../../lib/surfaces";
import { DutyWidget } from "../dispatch/duty-widget";
import { DispatchRealtimeProvider } from "./dispatch-realtime";
import { CommandPalette } from "./command-palette";
import { FloatDock, FloatLayer } from "./float-layer";
import { WorkspaceGrid } from "./grid";
import { layoutIcon, layoutIconKeys } from "./layout-icons";
import { LiveStateProvider } from "./live-state";
import { LiveStatusIndicator } from "./live-status";
import { PanelHost } from "./panel-host";
import { useConfirm } from "./use-confirm";
import { WorkspaceProvider, canUseDispatch, useWorkspace, type Density } from "./workspace-context";

interface WorkspaceProps {
  access: CadAccess;
  dispatch: CadDispatchSnapshot | null;
}

/** The search shortcut, as it's printed on this keyboard. */
const SEARCH_KEY = /mac/i.test(navigator.platform) ? "⌘K" : "Ctrl K";

/** Grid gutter per density (row height is derived from the viewport). */
const DENSITY_METRICS = {
  comfortable: { gap: 8 },
  compact: { gap: 6 }
} as const;

/**
 * The persistent CAD workspace shell: a Top Bar, a Layout Bar (the user's
 * editable layouts + edit/density controls), and a free-form snap grid of panel
 * windows (with detached + maximized overlays). Panels are gated by
 * enabled-module ∩ capability; the whole shell subscribes once to the live
 * transports.
 */
export function Workspace({ access, dispatch }: WorkspaceProps) {
  return (
    <CadOptionsProvider access={access}>
      <LiveStateProvider>
        <DispatchRealtimeProvider initial={dispatch}>
          <WorkspaceProvider access={access}>
            <WorkspaceShell access={access} />
          </WorkspaceProvider>
        </DispatchRealtimeProvider>
      </LiveStateProvider>
    </CadOptionsProvider>
  );
}

function WorkspaceShell({ access }: { access: CadAccess }) {
  const ws = useWorkspace();
  const {
    mode,
    setMode,
    layouts,
    layoutsPending,
    activeLayout,
    setActiveLayout,
    editMode,
    setEditMode,
    density,
    setDensity,
    maximizedKey,
    setMaximized,
    setWindows,
    addWindow,
    removeWindow,
    setWindowState
  } = ws;
  const dispatchEnabled = canUseDispatch(access);

  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((current) => !current);
        return;
      }
      // Escape leaves edit mode — unless a dialog/menu/palette is capturing it.
      if (event.key === "Escape" && editMode) {
        const overlay = document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"],[data-radix-popper-content-wrapper]'
        );
        if (!overlay) setEditMode(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editMode, setEditMode]);

  const metrics = DENSITY_METRICS[density];

  // Which surfaces the member may actually see.
  const canSee = useMemo(() => {
    const map = new Map<string, SurfaceDefinition>();
    for (const surface of surfaceRegistry) {
      if (canSeeSurface(access, surface)) map.set(surface.key, surface);
    }
    return map;
  }, [access]);

  const windows = activeLayout?.windows ?? [];
  const renderable = (win: CadLayoutWindow) => canSee.has(win.surfaceKey);

  // Partition the active layout's windows: tiled (in the grid), detached
  // (floating overlays), and the rest (hidden by permission / maximized) which
  // we preserve untouched through edits.
  const tiled = windows.filter(
    (w) => renderable(w) && w.state !== "detached" && w.surfaceKey !== maximizedKey
  );
  const detached = windows.filter((w) => renderable(w) && w.state === "detached");
  const rest = windows.filter(
    (w) => !(renderable(w) && w.state !== "detached" && w.surfaceKey !== maximizedKey)
  );
  const maximizedWin = maximizedKey ? windows.find((w) => w.surfaceKey === maximizedKey) : undefined;
  const maximizedSurface = maximizedWin && renderable(maximizedWin) ? canSee.get(maximizedWin.surfaceKey) : undefined;

  // Surfaces the member can see but hasn't placed in this layout (Add window).
  const placedKeys = new Set(windows.map((w) => w.surfaceKey));
  const addable = [...canSee.values()].filter((surface) => !placedKeys.has(surface.key));

  return (
    <div
      data-density={density}
      className="flex h-screen flex-col bg-background text-foreground"
    >
      <CadTopBar
        centerSlot={
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-8 w-full min-w-8 max-w-md items-center justify-center gap-2 rounded border border-input bg-background px-2 sm:justify-start sm:px-3 text-sm text-muted-foreground outline-none hover:border-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Search the CAD"
          >
            <Search className="size-4 shrink-0" />
            <span className="hidden truncate sm:inline">Plate, name or call</span>
            <Kbd className="ml-auto hidden sm:inline-flex">{SEARCH_KEY}</Kbd>
          </button>
        }
        statusSlot={
          <div className="flex items-center gap-3">
            <DutyWidget access={access} />
            <LiveStatusIndicator />
          </div>
        }
      />

      <LayoutBar
        mode={mode}
        setMode={setMode}
        dispatchEnabled={dispatchEnabled}
        layouts={layouts}
        activeLayout={activeLayout}
        onSelect={setActiveLayout}
        editMode={editMode}
        setEditMode={setEditMode}
        density={density}
        setDensity={setDensity}
        addable={addable}
        onAddWindow={addWindow}
      />

      <div className="relative mx-2 mb-2 min-h-0 flex-1">
        {layoutsPending ? (
          <LoadingState label="Loading your workspace…" />
        ) : !activeLayout ? (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              title="No layouts"
              description="Create one with the plus button above."
            />
          </div>
        ) : tiled.length === 0 && detached.length === 0 && !maximizedSurface ? (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              title="Empty layout"
              description={
                addable.length > 0
                  ? "Add a panel from the bar above."
                  : "None of your ranks can use the CAD's panels yet."
              }
            />
          </div>
        ) : (
          <WorkspaceGrid
            windows={tiled}
            editMode={editMode}
            gap={metrics.gap}
            onChange={(next) => setWindows([...next, ...rest])}
            titleFor={(win) => canSee.get(win.surfaceKey)?.title ?? win.surfaceKey}
            renderWindow={(win, opts) => {
              const surface = canSee.get(win.surfaceKey);
              if (!surface) return null;
              return (
                <PanelHost
                  surface={surface}
                  access={access}
                  editMode={opts.editMode}
                  onMovePointerDown={opts.onMovePointerDown}
                  onMaximize={() => setWindowState(win.surfaceKey, "maximized")}
                  onDetach={() => setWindowState(win.surfaceKey, "detached")}
                  onClose={() => removeWindow(win.surfaceKey)}
                />
              );
            }}
          />
        )}

        {/* Detached (floating) windows. */}
        {detached.map((win) => {
          const surface = canSee.get(win.surfaceKey);
          if (!surface) return null;
          return (
            <DetachedWindow
              key={win.surfaceKey}
              win={win}
              defaultSize={surface.defaultSize}
              title={surface.title}
              onChange={(box) =>
                setWindows(windows.map((w) => (w.surfaceKey === win.surfaceKey ? { ...w, detached: box } : w)))
              }
            >
              {(onMovePointerDown) => (
                <PanelHost
                  surface={surface}
                  access={access}
                  detached
                  onMovePointerDown={onMovePointerDown}
                  onRedock={() => setWindowState(win.surfaceKey, "tiled")}
                  onMaximize={() => setWindowState(win.surfaceKey, "maximized")}
                  onClose={() => removeWindow(win.surfaceKey)}
                />
              )}
            </DetachedWindow>
          );
        })}

        {/* Maximized overlay. */}
        {maximizedSurface ? (
          <div className="absolute inset-0 z-40 bg-background">
            <PanelHost
              surface={maximizedSurface}
              access={access}
              maximized
              onRestore={() => setMaximized(null)}
              onClose={() => {
                removeWindow(maximizedSurface.key);
                setMaximized(null);
              }}
            />
          </div>
        ) : null}

        {/* Floating detail/form windows (the popup model). */}
        <FloatLayer />
      </div>

      <FloatDock />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        access={access}
      />
    </div>
  );
}

/** The layout create/rename dialog's working state (name + icon). */
interface LayoutDialogState {
  mode: "create" | "rename";
  id?: string;
  value: string;
  iconName: string;
}

function LayoutBar({
  mode,
  setMode,
  dispatchEnabled,
  layouts,
  activeLayout,
  onSelect,
  editMode,
  setEditMode,
  density,
  setDensity,
  addable,
  onAddWindow
}: {
  mode: CadLayoutMode;
  setMode: (mode: CadLayoutMode) => void;
  dispatchEnabled: boolean;
  layouts: CadWorkspaceLayout[];
  activeLayout: CadWorkspaceLayout | null;
  onSelect: (id: string) => void;
  editMode: boolean;
  setEditMode: (value: boolean) => void;
  density: Density;
  setDensity: (value: Density) => void;
  addable: SurfaceDefinition[];
  onAddWindow: (surfaceKey: string) => void;
}) {
  const ws = useWorkspace();
  const { toast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const [nameDialog, setNameDialog] = useState<LayoutDialogState | null>(null);

  const submitName = async () => {
    if (!nameDialog) return;
    const value = nameDialog.value.trim();
    if (!value) return;
    try {
      if (nameDialog.mode === "create") {
        await ws.createLayout({ name: value, iconName: nameDialog.iconName });
      } else if (nameDialog.id) {
        ws.renameLayout(nameDialog.id, { name: value, iconName: nameDialog.iconName });
      }
      setNameDialog(null);
    } catch (error) {
      toast({ title: errorMessage(error), variant: "destructive" });
    }
  };

  return (
    <PanelToolbar className="px-2 pb-0 pt-2">
      {/* Mode switch — the top-level CAD ⇄ Dispatch context (dispatch-gated). */}
      {dispatchEnabled ? (
        <div className="shrink-0">
          <SegmentedControl value={mode} onValueChange={(value) => value && setMode(value as CadLayoutMode)}>
            <SegmentedControlItem value="cad">CAD</SegmentedControlItem>
            <SegmentedControlItem value="dispatch">Dispatch</SegmentedControlItem>
          </SegmentedControl>
        </div>
      ) : null}

      {/* Layout tabs */}
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-thin">
        {layouts.map((layout) => {
          const Icon = layoutIcon(layout.iconName);
          const active = layout.id === activeLayout?.id;
          return (
            <button
              key={layout.id}
              type="button"
              onClick={() => onSelect(layout.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded px-3 py-1.5 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 ${
                active
                  ? "bg-secondary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Icon aria-hidden />
              {layout.name}
            </button>
          );
        })}
        <IconButton
          size="xs"
          variant="ghost"
          label="New layout"
          onClick={() => setNameDialog({ mode: "create", value: "", iconName: "layout-grid" })}
        >
          <Plus />
        </IconButton>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {/* Add panel */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="xs" disabled={addable.length === 0}>
              <Plus aria-hidden />
              Add panel
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-80 min-w-[13rem] overflow-auto">
            <DropdownMenuLabel>Add panel</DropdownMenuLabel>
            {addable.map((surface) => (
              <DropdownMenuItem key={surface.key} onSelect={() => onAddWindow(surface.key)}>
                {surface.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Density */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton size="xs" variant="ghost" label="Density">
              <SlidersHorizontal />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Density</DropdownMenuLabel>
            <div className="p-1">
              <SegmentedControl value={density} onValueChange={(v) => v && setDensity(v as typeof density)}>
                <SegmentedControlItem value="comfortable">Comfortable</SegmentedControlItem>
                <SegmentedControlItem value="compact">Compact</SegmentedControlItem>
              </SegmentedControl>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Edit toggle */}
        <Button
          variant={editMode ? "primary" : "ghost"}
          size="xs"
          onClick={() => setEditMode(!editMode)}
          title="Move and resize panels"
        >
          {editMode ? <Check aria-hidden /> : <Settings2 aria-hidden />}
          {editMode ? "Done" : "Arrange"}
        </Button>

        {/* Layout menu */}
        {activeLayout ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="xs" variant="ghost" label="Layout options">
                <MoreVertical />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[12rem]">
              <DropdownMenuLabel className="truncate">{activeLayout.name}</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() =>
                  setNameDialog({
                    mode: "rename",
                    id: activeLayout.id,
                    value: activeLayout.name,
                    iconName: activeLayout.iconName || "layout-grid"
                  })
                }
              >
                Name and icon
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void ws.duplicateLayout(activeLayout.id)}>
                Duplicate
              </DropdownMenuItem>
              {activeLayout.seedId ? (
                <DropdownMenuItem onSelect={() => ws.resetLayout(activeLayout.id)}>
                  Reset to default
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                disabled={Boolean(activeLayout.seedId)}
                onSelect={() => {
                  if (activeLayout.seedId) return;
                  confirm({
                    title: `Delete "${activeLayout.name}"?`,
                    description:
                      "Its panels stay available in your other layouts.",
                    confirmLabel: "Delete layout",
                    destructive: true,
                    // Let it throw: ConfirmDialog keeps itself open and shows why.
                    onConfirm: () => ws.deleteLayout(activeLayout.id)
                  });
                }}
              >
                Delete layout
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <Dialog open={Boolean(nameDialog)} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{nameDialog?.mode === "rename" ? "Edit layout" : "New layout"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitName();
            }}
          >
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input
                autoFocus
                value={nameDialog?.value ?? ""}
                onChange={(event) => setNameDialog((prev) => (prev ? { ...prev, value: event.target.value } : prev))}
                placeholder="Night watch"
                maxLength={60}
              />
            </Field>
            <Field className="mt-4">
              <FieldLabel>Icon</FieldLabel>
              <div className="flex flex-wrap gap-1">
                {layoutIconKeys.map((key) => {
                  const Icon = layoutIcon(key);
                  const active = nameDialog?.iconName === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={key}
                      aria-pressed={active}
                      onClick={() => setNameDialog((prev) => (prev ? { ...prev, iconName: key } : prev))}
                      className={`flex size-8 items-center justify-center rounded border outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 ${
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                      }`}
                    >
                      <Icon aria-hidden />
                    </button>
                  );
                })}
              </div>
            </Field>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setNameDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!nameDialog?.value.trim()}>
                {nameDialog?.mode === "rename" ? "Save layout" : "Create layout"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </PanelToolbar>
  );
}

/** Smallest a detached panel can be dragged down to before its chrome stops working. */
const MIN_DETACHED = { w: 320, h: 220 } as const;

function clampTo(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * A floating, draggable, resizable detached window (a pop-out for quick
 * reference). Its box is persisted on the layout, so a panel keeps the size it
 * was given instead of every detached panel being one fixed rectangle; the
 * surface's registered `defaultSize` is what it opens at the first time.
 */
function DetachedWindow({
  win,
  defaultSize,
  title,
  onChange,
  children
}: {
  win: CadLayoutWindow;
  defaultSize: { width: number; height: number };
  title: string;
  onChange: (box: { x: number; y: number; w: number; h: number }) => void;
  children: (onMovePointerDown: (event: ReactPointerEvent) => void) => React.ReactNode;
}) {
  const [box, setBox] = useState(
    () => win.detached ?? { x: 96, y: 96, w: defaultSize.width, h: defaultSize.height }
  );
  const ref = useRef<HTMLDivElement>(null);

  /** The workspace area a detached window is positioned against. */
  const area = () => {
    const parent = ref.current?.offsetParent as HTMLElement | null;
    return {
      width: parent?.clientWidth ?? window.innerWidth,
      height: parent?.clientHeight ?? window.innerHeight
    };
  };

  const onMovePointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = box;
    const bounds = area();
    const onMove = (ev: PointerEvent) => {
      // Clamp both edges, not just the top-left: a window dragged past the right
      // or bottom edge would otherwise have no way back.
      setBox((current) => ({
        ...current,
        x: clampTo(origin.x + ev.clientX - startX, 0, Math.max(0, bounds.width - current.w)),
        y: clampTo(origin.y + ev.clientY - startY, 0, Math.max(0, bounds.height - current.h))
      }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setBox((current) => {
        onChange(current);
        return current;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onResizePointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = box;
    const bounds = area();
    const onMove = (ev: PointerEvent) => {
      setBox((current) => ({
        ...current,
        w: clampTo(origin.w + ev.clientX - startX, MIN_DETACHED.w, Math.max(MIN_DETACHED.w, bounds.width - origin.x)),
        h: clampTo(origin.h + ev.clientY - startY, MIN_DETACHED.h, Math.max(MIN_DETACHED.h, bounds.height - origin.y))
      }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setBox((current) => {
        onChange(current);
        return current;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div ref={ref} className="absolute z-30" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
      {children(onMovePointerDown)}
      <div
        role="separator"
        aria-label={`Resize ${title} window`}
        onPointerDown={onResizePointerDown}
        className="absolute bottom-0 right-0 size-4 cursor-se-resize touch-none"
      />
    </div>
  );
}
