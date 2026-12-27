import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";

import {
  cadRealtimeUrl,
  type CadDispatchSnapshot,
  type CadRealtimeEvent
} from "../../lib/api";
import { cadKeys, invalidateCalls, invalidateUnits } from "../../lib/query";

interface DispatchRealtimeProviderProps {
  initial: CadDispatchSnapshot | null;
  children: ReactNode;
}

/**
 * Honest connection state for the authoritative CAD websocket:
 * - `connecting` — opening the socket (or reopening after a drop).
 * - `open` — receiving dispatch snapshots.
 * - `disconnected` — the socket dropped; we're retrying, less and less often.
 *
 * The board queries are push-fed with `staleTime: Infinity`, so a dropped socket
 * freezes calls and units. That has to be visible rather than hidden behind the
 * game feed's own "Live" badge.
 */
export type DispatchLinkStatus = "connecting" | "open" | "disconnected";

type BoardListener = (before: CadDispatchSnapshot, after: CadDispatchSnapshot) => void;
const boardListeners = new Set<BoardListener>();

/**
 * Hear what changes on the board while it is live. The first load and everything missed
 * while the connection was down don't count as changes.
 */
export function onBoardChange(listener: BoardListener): () => void {
  boardListeners.add(listener);
  return () => boardListeners.delete(listener);
}

const DispatchLinkContext = createContext<DispatchLinkStatus>("connecting");

/** Read the CAD websocket's connection state (Top Bar indicator, panel chrome). */
export function useDispatchLink(): DispatchLinkStatus {
  return useContext(DispatchLinkContext);
}

const RECONNECT_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
/** The server's close code for someone who may not (or no longer) use the CAD. */
const ACCESS_REFUSED = 1008;

export function DispatchRealtimeProvider({
  initial,
  children
}: DispatchRealtimeProviderProps) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<DispatchLinkStatus>("connecting");

  useEffect(() => {
    if (initial) {
      applyDispatchSnapshot(queryClient, initial);
    }
  }, [initial, queryClient]);

  // Tracks whether this mount has ever had an open socket, so the first connect
  // doesn't trigger a redundant refetch of the data the bootstrap just seeded.
  const hadConnection = useRef(false);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | null = null;
    let reconnect: number | null = null;
    let reconnectMs = RECONNECT_MS;

    hadConnection.current = false;
    setStatus("connecting");

    const connect = () => {
      let board: CadDispatchSnapshot | null = null;
      socket = new WebSocket(cadRealtimeUrl());

      socket.onopen = () => {
        if (stopped) return;
        setStatus("open");
        // A reconnect means we missed every update while the socket was down,
        // and the board queries never expire on their own — pull them fresh.
        if (hadConnection.current) {
          invalidateUnits(queryClient);
          invalidateCalls(queryClient);
          void queryClient.invalidateQueries({ queryKey: cadKeys.panics() });
          void queryClient.invalidateQueries({ queryKey: ["cad", "call"] });
        }
        hadConnection.current = true;
      };

      socket.onmessage = (event) => {
        const message = parseRealtimeEvent(event.data);
        if (!message) {
          return;
        }
        // Not on open: a refused socket opens before the server closes it.
        reconnectMs = RECONNECT_MS;

        if (message.type === "access.changed") {
          recheckAccess(queryClient);
          return;
        }

        applyDispatchSnapshot(queryClient, message.snapshot);
        const before = board;
        board = message.snapshot;
        if (before) boardListeners.forEach((listener) => listener(before, message.snapshot));
        void queryClient.invalidateQueries({ queryKey: ["cad", "call"] });
      };

      socket.onclose = (event) => {
        if (stopped) {
          return;
        }
        setStatus("disconnected");
        if (event.code === ACCESS_REFUSED) {
          recheckAccess(queryClient);
          // Covers an expired session, which sends the member to the login page.
          void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
        }
        reconnect = window.setTimeout(connect, reconnectMs);
        reconnectMs = Math.min(reconnectMs * 2, RECONNECT_MAX_MS);
      };
    };

    connect();

    return () => {
      stopped = true;
      if (reconnect !== null) {
        window.clearTimeout(reconnect);
      }
      socket?.close();
    };
  }, [queryClient]);

  return <DispatchLinkContext.Provider value={status}>{children}</DispatchLinkContext.Provider>;
}

/** Ask again what this member may see; the layout swaps the workspace out if it's gone. */
function recheckAccess(queryClient: QueryClient) {
  for (const key of ["community", "access", "bootstrap"]) {
    void queryClient.invalidateQueries({ queryKey: ["cad", key] });
  }
}

function parseRealtimeEvent(value: unknown): CadRealtimeEvent | null {
  if (typeof value !== "string") {
    return null;
  }

  try {
    const parsed = JSON.parse(value) as CadRealtimeEvent;
    if (
      (parsed.type === "dispatch.snapshot" || parsed.type === "dispatch.updated") &&
      parsed.snapshot
    ) {
      return parsed;
    }
    if (parsed.type === "access.changed") {
      return parsed;
    }
  } catch {
    return null;
  }

  return null;
}

function applyDispatchSnapshot(queryClient: QueryClient, snapshot: CadDispatchSnapshot) {
  queryClient.setQueryData(cadKeys.units(), snapshot.units);
  queryClient.setQueryData(cadKeys.openCalls(), snapshot.calls);
  queryClient.setQueryData(cadKeys.panics(), snapshot.panics);
}
