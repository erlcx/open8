import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { Maximize2, Minimize2, MoreVertical, PanelTop, PictureInPicture2, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Panel,
  PanelContent,
  PanelHeader,
  PanelHeaderActions,
  PanelTitle
} from "@openten8/ui";

import type { CadAccess } from "../../lib/api";
import type { SurfaceDefinition } from "../../lib/surfaces";
import { PanelHeaderSlotProvider } from "./panel-header-slot";

interface PanelHostProps {
  surface: SurfaceDefinition;
  access: CadAccess;
  /** Grid edit mode — the header becomes a drag handle. */
  editMode?: boolean;
  maximized?: boolean;
  detached?: boolean;
  /** Begins a move drag when the header is grabbed (edit mode / detached). */
  onMovePointerDown?: (event: ReactPointerEvent) => void;
  onMaximize?: () => void;
  onRestore?: () => void;
  onDetach?: () => void;
  onRedock?: () => void;
  onClose?: () => void;
}

/**
 * Renders one panel surface with its chrome: a title, the surface's header-slot
 * actions (portaled up via {@link PanelHeaderSlotProvider}), a compact actions
 * menu (maximize / detach / close), and the surface component itself. The outer
 * placement (grid tile, maximized overlay, detached overlay) is owned by the
 * workspace; this component fills its container.
 */
export function PanelHost({
  surface,
  access,
  editMode = false,
  maximized = false,
  detached = false,
  onMovePointerDown,
  onMaximize,
  onRestore,
  onDetach,
  onRedock,
  onClose
}: PanelHostProps) {
  const Surface = surface.component;
  const draggable = Boolean(onMovePointerDown) && (editMode || detached);
  // The registry's declared presentations are the contract for this menu: the
  // overview, for instance, is docked/focused only and must not offer "Detach".
  const canFocus = surface.presentations.includes("focused");
  const canFloat = surface.presentations.includes("floating");
  // The header element surfaces portal their compact primary actions into.
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);

  return (
    <Panel
      presentation={maximized ? "focused" : detached ? "floating" : "docked"}
      className="h-full"
    >
      <PanelHeader
        compact={!maximized}
        draggable={draggable}
        onPointerDown={draggable ? onMovePointerDown : undefined}
      >
        <PanelTitle icon={surface.icon}>{surface.title}</PanelTitle>
        {/* Interactive controls must not start a header drag. */}
        <PanelHeaderActions onPointerDown={(event) => event.stopPropagation()}>
          <div ref={setHeaderSlot} className="flex min-w-0 items-center gap-1.5 empty:hidden" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="xs" variant="ghost" label={`${surface.title} panel options`}>
                <MoreVertical />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[11rem]">
              {maximized ? (
                <DropdownMenuItem onSelect={() => onRestore?.()}>
                  <Minimize2 aria-hidden />
                  Restore
                </DropdownMenuItem>
              ) : canFocus ? (
                <DropdownMenuItem onSelect={() => onMaximize?.()}>
                  <Maximize2 aria-hidden />
                  Maximize
                </DropdownMenuItem>
              ) : null}
              {detached ? (
                <DropdownMenuItem onSelect={() => onRedock?.()}>
                  <PanelTop aria-hidden />
                  Dock in grid
                </DropdownMenuItem>
              ) : canFloat ? (
                <DropdownMenuItem onSelect={() => onDetach?.()}>
                  <PictureInPicture2 aria-hidden />
                  Detach
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => onClose?.()}>
                <X aria-hidden />
                Close
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </PanelHeaderActions>
      </PanelHeader>
      <PanelContent padded={false}>
        <PanelHeaderSlotProvider value={headerSlot}>
          <Surface access={access} surfaceKey={surface.key} />
        </PanelHeaderSlotProvider>
      </PanelContent>
    </Panel>
  );
}
