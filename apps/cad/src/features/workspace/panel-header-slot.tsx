import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * The panel-chrome header slot: `PanelHost` renders one panel
 * header (title + actions); a surface never draws its own duplicate title row.
 * Instead it renders `<PanelHeaderSlot>` anywhere in its tree to portal compact
 * primary actions — a count badge, a "New …" button, a small filter — up into
 * the chrome header, right before the panel options menu. Because the children
 * are portaled (not remounted), they keep using the surface's own state.
 */
const PanelHeaderSlotContext = createContext<HTMLElement | null>(null);

/** Provider wired by `PanelHost` to its header's slot element. */
export const PanelHeaderSlotProvider = PanelHeaderSlotContext.Provider;

/**
 * Portals compact actions into the hosting panel's chrome header. Renders
 * nothing when the surface is mounted outside a `PanelHost` (e.g. in tests).
 */
export function PanelHeaderSlot({ children }: { children: ReactNode }) {
  const target = useContext(PanelHeaderSlotContext);
  if (!target) return null;
  return createPortal(children, target);
}
