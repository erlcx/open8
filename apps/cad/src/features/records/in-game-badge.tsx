import { Tooltip, TooltipContent, TooltipTrigger } from "@open8/ui";
import type { ReactNode } from "react";

import { useLiveState } from "../live/live-state";

/**
 * Whether a person or vehicle is in the game right now, from the workspace's one live feed.
 * The registry stays the source of truth: these show nothing unless the feed is live and a
 * match exists.
 */
function InGame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex shrink-0 items-center gap-2 text-sm">
          <span className="size-2 rounded-full bg-success" aria-hidden />
          <span className="max-sm:sr-only">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{children}</TooltipContent>
    </Tooltip>
  );
}

/** A character's owning member, matched by Roblox id. */
export function CivilianPresence({ robloxUserId }: { robloxUserId: string | null }) {
  const { state, status } = useLiveState();
  if (!robloxUserId || status !== "live" || !state) return null;

  const player = state.players.find((entry) => entry.robloxId === robloxUserId);
  if (!player) return null;

  const where = [
    player.location?.street,
    player.location?.postal ? `postal ${player.location.postal}` : null
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <InGame label="In the game">
      <p className="font-semibold">{player.name}</p>
      <p>{[player.team, player.callsign].filter(Boolean).join(", ")}</p>
      {where ? <p>{where}</p> : null}
    </InGame>
  );
}

/** A vehicle that's out on the map, matched by plate. */
export function VehiclePresence({ plate }: { plate: string }) {
  const { state, status } = useLiveState();
  if (status !== "live" || !state) return null;

  const normalized = plate.trim().toUpperCase();
  const live = state.vehicles.find((entry) => entry.plate.trim().toUpperCase() === normalized);
  if (!live) return null;

  return (
    <InGame label="In the game">
      <p className="font-semibold">{[live.colorName, live.name].filter(Boolean).join(" ")}</p>
      <p>Driven by {live.owner}</p>
    </InGame>
  );
}
