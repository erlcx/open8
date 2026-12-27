import { PanelStateIndicator, type PanelState } from "@openten8/ui";

import { useDispatchLink, type DispatchLinkStatus } from "./dispatch-realtime";
import { useLiveState, type LiveStatus } from "./live-state";

/**
 * Top Bar connection state for the two transports the workspace runs on, side by
 * side, because they fail independently and mean different things:
 *
 * - **CAD** — the authoritative websocket that pushes calls and units. The board
 *   queries never expire on their own, so a dropped socket silently freezes the
 *   board; that has to be visible.
 * - **Game** — the complementary live feed from the game server. "No game data"
 *   and "server offline" are normal (muted) conditions here, not errors.
 */
export function LiveStatusIndicator() {
  return (
    <span className="flex items-center gap-3">
      <CadLinkIndicator />
      <GameFeedIndicator />
    </span>
  );
}

const CAD_LINK: Record<DispatchLinkStatus, { state: PanelState; label: string; title: string }> = {
  connecting: {
    state: "loading",
    label: "CAD",
    title: "Connecting to the dispatch feed…"
  },
  open: {
    state: "live",
    label: "CAD",
    title: "Connected — calls and units are updating live."
  },
  disconnected: {
    state: "disconnected",
    label: "CAD offline",
    title: "The dispatch feed dropped — reconnecting. Calls and units may be out of date."
  }
};

function CadLinkIndicator() {
  const { state, label, title } = CAD_LINK[useDispatchLink()];
  return <PanelStateIndicator state={state} label={label} title={title} />;
}

const GAME_FEED: Record<LiveStatus, { state: PanelState; label: string; title: string }> = {
  connecting: { state: "loading", label: "Game", title: "Opening the live game feed…" },
  live: { state: "live", label: "Game", title: "Receiving live game data" },
  "no-data": {
    state: "stale",
    label: "No game data",
    title:
      "No game data has arrived this session. Connect your game server in the CMS under Game integration to feed live data."
  },
  offline: {
    state: "stale",
    label: "Server offline",
    title: "The game server is offline — live data resumes when it comes back up."
  },
  stale: {
    state: "stale",
    label: "Game stale",
    title: "Live game data stopped updating — the last update is over a minute old."
  },
  disconnected: {
    state: "disconnected",
    label: "Game offline",
    title: "The live game feed dropped — reconnecting…"
  }
};

function GameFeedIndicator() {
  const { status } = useLiveState();
  const { state, label, title } = GAME_FEED[status];
  // "No game data" and "server offline" are ordinary conditions, not faults —
  // they use the same indicator, toned down rather than alarmed.
  const muted = status === "no-data" || status === "offline";
  return (
    <PanelStateIndicator
      state={state}
      label={label}
      title={title}
      className={muted ? "text-muted-foreground" : undefined}
    />
  );
}
