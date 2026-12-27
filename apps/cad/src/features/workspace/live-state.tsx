import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { api, liveStreamUrl, type LiveServerState } from "../../lib/api";

/**
 * Honest connection state for the live transport, surfaced in the Top Bar and on
 * any panel consuming live data:
 * - `connecting` — still opening the stream / fetching the first snapshot.
 * - `no-data` — the transport settled but no game data has ever arrived this
 *   session (no game linked / the integration isn't feeding). Not an error.
 * - `live` — receiving fresh updates with the game server online.
 * - `offline` — data is flowing but the game server reports itself offline.
 * - `stale` — we had game data and it stopped updating recently.
 * - `disconnected` — the SSE stream dropped (it is reconnecting).
 */
export type LiveStatus = "connecting" | "no-data" | "live" | "offline" | "stale" | "disconnected";

export interface LiveState {
  /** The latest normalized server snapshot, or `null` until the first poll. */
  state: LiveServerState | null;
  status: LiveStatus;
  /** When the last update was received (ms epoch), or `null` if none yet. */
  lastUpdatedAt: number | null;
  /** Whether a live game connection has produced any data this session. */
  hasData: boolean;
}

const LiveStateContext = createContext<LiveState | null>(null);

/** Treat the stream as stale if no update has arrived within this window. */
const STALE_AFTER_MS = 60_000;
/** Re-evaluate staleness on this cadence (no event re-renders between updates). */
const TICK_MS = 10_000;
/** Wait before reopening a stream the browser gave up on, doubling up to the maximum. */
const RETRY_MS = 2_000;
const RETRY_MAX_MS = 60_000;

/**
 * Subscribes the workspace **once** to the live transport
 * (apps/integrations snapshot + SSE) under the existing CAD-access gate, and
 * exposes the live state to any panel via {@link useLiveState}. There is never a
 * per-panel duplicate stream, and the state is real (polled), never faked.
 */
export function LiveStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LiveServerState | null>(null);
  const [connection, setConnection] = useState<"connecting" | "open" | "error">("connecting");
  const lastUpdatedAt = useRef<number | null>(null);
  // Whether a game connection has produced any (non-null) data this session.
  const hadData = useRef(false);
  // Forces a re-render so derived staleness reflects elapsed time.
  const [, setTick] = useState(0);

  // Initial snapshot — also the surface for 401/403 errors (EventSource errors
  // are opaque). The SSE stream below carries every subsequent update.
  const snapshot = useQuery({
    queryKey: ["cad", "live"],
    queryFn: () => api.getLiveSnapshot(),
    staleTime: Infinity,
    retry: false
  });

  useEffect(() => {
    if (snapshot.data) {
      setState(snapshot.data);
      lastUpdatedAt.current = Date.now();
      hadData.current = true;
    }
  }, [snapshot.data]);

  useEffect(() => {
    // Everything below is scoped to one community. Without this reset a switch
    // leaves the previous community's players on the live map, in the 911 tray,
    // and behind every presence badge while the status still reads "live".
    setState(null);
    setConnection("connecting");
    lastUpdatedAt.current = null;
    hadData.current = false;

    let source: EventSource;
    let retry: number | undefined;
    let retryMs = RETRY_MS;

    const connect = () => {
      source = new EventSource(liveStreamUrl(), { withCredentials: true });
      source.onopen = () => {
        retryMs = RETRY_MS;
        setConnection("open");
      };
      source.onmessage = (event) => {
        setConnection("open");
        lastUpdatedAt.current = Date.now();
        try {
          const parsed = JSON.parse(event.data) as LiveServerState | null;
          setState(parsed);
          if (parsed) hadData.current = true;
        } catch {
          // Heartbeats are comment lines (": ping"), never onmessage; ignore any
          // malformed payload rather than tearing down the stream.
        }
      };
      source.onerror = () => {
        setConnection("error");
        // The browser reconnects after a dropped connection, but one error response
        // (a restarting service, say) makes it stop for good.
        if (source.readyState === EventSource.CLOSED) {
          retry = window.setTimeout(connect, retryMs);
          retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
        }
      };
    };
    connect();

    return () => {
      window.clearTimeout(retry);
      source.close();
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(id);
  }, []);

  const status = deriveStatus(connection, !snapshot.isPending, state, lastUpdatedAt.current);

  const value: LiveState = {
    state,
    status,
    lastUpdatedAt: lastUpdatedAt.current,
    hasData: hadData.current
  };

  return <LiveStateContext.Provider value={value}>{children}</LiveStateContext.Provider>;
}

function deriveStatus(
  connection: "connecting" | "open" | "error",
  snapshotSettled: boolean,
  state: LiveServerState | null,
  lastUpdatedAt: number | null
): LiveStatus {
  if (connection === "error") return "disconnected";
  if (state === null) {
    // Nothing has arrived: either the transport is still opening, or it settled
    // without game data (no game linked / integration not feeding) — honest,
    // not an alarming "stale".
    return snapshotSettled ? "no-data" : "connecting";
  }
  const fresh = lastUpdatedAt !== null && Date.now() - lastUpdatedAt < STALE_AFTER_MS;
  if (!fresh) return "stale";
  return state.online ? "live" : "offline";
}

/** Read the shared live state from any panel inside the workspace. */
export function useLiveState(): LiveState {
  const value = useContext(LiveStateContext);
  if (!value) {
    throw new Error("useLiveState must be used within a LiveStateProvider");
  }
  return value;
}
