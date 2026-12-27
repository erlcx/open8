import { PanelStateIndicator, type PanelState } from "@open8/ui";

import { useDispatchLink, type DispatchLinkStatus } from "./dispatch-realtime";
import { useLiveState, type LiveStatus } from "./live-state";

interface Problem {
  state: PanelState;
  label: string;
  title: string;
}

/** A dropped socket silently freezes the boards, so this has to be noticed. */
const CAD_PROBLEM: Partial<Record<DispatchLinkStatus, Problem>> = {
  disconnected: {
    state: "disconnected",
    label: "Reconnecting",
    title: "Calls and units may be out of date."
  }
};

const GAME_PROBLEM: Partial<Record<LiveStatus, Problem>> = {
  stale: {
    state: "stale",
    label: "Game not updating",
    title: "The last update from the game server is over a minute old."
  },
  disconnected: {
    state: "stale",
    label: "Game reconnecting",
    title: "Player positions and 911 calls may be out of date."
  }
};

/**
 * What's wrong with the two feeds the workspace runs on, in the top bar: the CAD's own
 * (calls and units) and the game server's. Nothing shows while both work, or while there
 * simply is no game server to hear from.
 */
export function LiveStatusIndicator() {
  const problems = [CAD_PROBLEM[useDispatchLink()], GAME_PROBLEM[useLiveState().status]];
  return problems.map((problem) =>
    problem ? <PanelStateIndicator key={problem.label} {...problem} /> : null
  );
}
