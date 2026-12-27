import { NavLink } from "react-router-dom";
import { cn } from "@open8/ui";

import type { CadAccess } from "../../lib/api";
import { canGoOnDuty, canSeeBoard, canSeeHistory, canSeeRecords } from "../../lib/access";
import { paths } from "../../lib/paths";
import { useLiveState } from "../live/live-state";

/** The CAD's screens this member can use. The map needs a game server to show anything. */
export function CadNav({ access, className }: { access: CadAccess; className?: string }) {
  const { hasData } = useLiveState();
  const screens = [
    { to: paths.board, label: "Board", shown: canSeeBoard(access) },
    { to: paths.patrol, label: "Patrol", shown: canGoOnDuty(access) },
    { to: paths.records, label: "Records", shown: canSeeRecords(access) },
    { to: paths.map, label: "Map", shown: canSeeBoard(access) && hasData },
    { to: paths.history, label: "History", shown: canSeeHistory(access) }
  ].filter((screen) => screen.shown);
  if (screens.length < 2) return null;

  return (
    <nav aria-label="CAD" className={cn("gap-1", className)}>
      {screens.map(({ to, label }) => (
        <NavLink
          key={to}
          to={to}
          className="flex h-full items-center border-b-2 border-transparent px-3 text-sm font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:border-primary aria-[current=page]:text-foreground"
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
