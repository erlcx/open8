import { Car, Radio } from "lucide-react";
import { Badge, Tooltip, TooltipContent, TooltipTrigger } from "@openten8/ui";

import { useLiveState } from "../workspace/live-state";

/**
 * Live cross-reference badges. These read the workspace's single SSE
 * subscription and surface in-game presence as **complementary, non-authoritative**
 * data — the DB registry is always the source of truth. Nothing shows unless the
 * live feed is currently `live` and a match exists.
 */

/** "In-game" presence for a character's owning member, matched by Roblox id. */
export function CivilianPresenceBadge({ robloxUserId }: { robloxUserId: string | null }) {
  const { state, status } = useLiveState();
  if (!robloxUserId || status !== "live" || !state) return null;

  const player = state.players.find((entry) => entry.robloxId === robloxUserId);
  if (!player) return null;

  const location = player.location;
  const where = location
    ? [location.street, location.postal ? `Postal ${location.postal}` : null].filter(Boolean).join(" · ")
    : null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="success" className="gap-1.5">
          <Radio aria-hidden className="size-3" />
          In-game
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <div className="font-medium">{player.name}</div>
          <div className="text-muted-foreground">
            {player.team}
            {player.callsign ? ` · ${player.callsign}` : ""}
            {player.wantedLevel > 0 ? ` · wanted ${player.wantedLevel}` : ""}
          </div>
          {where ? <div className="text-muted-foreground">{where}</div> : null}
          <div className="text-muted-foreground">Live game data · complementary</div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/** "Spawned in-game" presence for a vehicle, matched by plate. */
export function VehiclePresenceBadge({ plate }: { plate: string }) {
  const { state, status } = useLiveState();
  if (status !== "live" || !state) return null;

  const normalized = plate.trim().toUpperCase();
  const live = state.vehicles.find((entry) => entry.plate.trim().toUpperCase() === normalized);
  if (!live) return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="success" className="gap-1.5">
          <Car aria-hidden className="size-3" />
          Spawned
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <div className="font-medium">{live.name}</div>
          <div className="text-muted-foreground">
            Driver {live.owner}
            {live.colorName ? ` · ${live.colorName}` : ""}
          </div>
          <div className="text-muted-foreground">Live game data · complementary</div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
