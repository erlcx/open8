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
 * - `disconnected` — the socket dropped; we're retrying every {@link RECONNECT_MS}.
 *
 * The board queries are push-fed with `staleTime: Infinity`, so a dropped socket
 * freezes calls and units. That has to be visible rather than hidden behind the
 * game feed's own "Live" badge.
 */
export type DispatchLinkStatus = "connecting" | "open" | "disconnected";

const DispatchLinkContext = createContext<DispatchLinkStatus>("connecting");

/** Read the CAD websocket's connection state (Top Bar indicator, panel chrome). */
export function useDispatchLink(): DispatchLinkStatus {
  return useContext(DispatchLinkContext);
}

const RECONNECT_MS = 2_000;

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

    hadConnection.current = false;
    setStatus("connecting");

    const connect = () => {
      socket = new WebSocket(cadRealtimeUrl());

      socket.onopen = () => {
        if (stopped) return;
        setStatus("open");
        // A reconnect means we missed every update while the socket was down,
        // and the board queries never expire on their own — pull them fresh.
        if (hadConnection.current) {
          invalidateUnits(queryClient);
          invalidateCalls(queryClient);
          void queryClient.invalidateQueries({ queryKey: ["cad", "call"] });
        }
        hadConnection.current = true;
      };

      socket.onmessage = (event) => {
        const message = parseRealtimeEvent(event.data);
        if (!message) {
          return;
        }

        if (message.type === "access.changed") {
          void queryClient.invalidateQueries({ queryKey: ["cad", "community"] });
          void queryClient.invalidateQueries({ queryKey: ["cad", "access"] });
          void queryClient.invalidateQueries({ queryKey: ["cad", "bootstrap"] });
          return;
        }

        applyDispatchSnapshot(queryClient, message.snapshot);
        void queryClient.invalidateQueries({ queryKey: ["cad", "call"] });
      };

      socket.onclose = () => {
        if (stopped) {
          return;
        }
        setStatus("disconnected");
        reconnect = window.setTimeout(connect, RECONNECT_MS);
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
}
