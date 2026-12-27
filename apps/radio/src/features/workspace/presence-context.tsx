import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { RadioParticipant } from "@openten8/types";

import { radioRealtimeUrl, type RadioPresenceEvent } from "../../lib/api";
import { radioKeys } from "../../lib/radio";
import { useVoice } from "./voice-context";

interface PresenceContextValue {
  /** Connected participants keyed by channel id (each in exactly one channel). */
  byChannel: Map<string, RadioParticipant[]>;
  /** Live presence-socket health, surfaced honestly in the UI. */
  connected: boolean;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

/** Reconnect backoff schedule (ms) for the presence WebSocket. */
const RECONNECT_BACKOFF = [1_000, 2_000, 4_000, 8_000];

export function PresenceProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { engine } = useVoice();
  const [participants, setParticipants] = useState<Map<string, RadioParticipant>>(new Map());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      socket = new WebSocket(radioRealtimeUrl());

      socket.onopen = () => {
        attempt = 0;
        setConnected(true);
      };

      socket.onmessage = (event) => {
        const message = parseEvent(event.data);
        if (!message) return;

        switch (message.type) {
          case "presence.snapshot":
            setParticipants(new Map(message.participants.map((p) => [p.membershipId, p])));
            break;
          case "presence.participant_joined":
            setParticipants((prev) => {
              const next = new Map(prev);
              next.set(message.participant.membershipId, message.participant);
              return next;
            });
            break;
          case "presence.participant_left":
            setParticipants((prev) => {
              const current = prev.get(message.membershipId);
              // Ignore a stale leave for a channel the member already moved on from.
              if (!current || current.channelId !== message.channelId) return prev;
              const next = new Map(prev);
              next.delete(message.membershipId);
              return next;
            });
            break;
          case "access.changed":
            // Grants/channels changed: refresh the tree and re-resolve the live
            // connection's token (which drops us cleanly if access was revoked).
            void queryClient.invalidateQueries({ queryKey: radioKeys.scope });
            void engine.reauthorize();
            break;
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (stopped) return;
        const delay = RECONNECT_BACKOFF[Math.min(attempt, RECONNECT_BACKOFF.length - 1)];
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      stopped = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [queryClient, engine]);

  const byChannel = new Map<string, RadioParticipant[]>();
  for (const participant of participants.values()) {
    const list = byChannel.get(participant.channelId) ?? [];
    list.push(participant);
    byChannel.set(participant.channelId, list);
  }
  for (const list of byChannel.values()) {
    list.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  return (
    <PresenceContext.Provider value={{ byChannel, connected }}>{children}</PresenceContext.Provider>
  );
}

export function usePresence(): PresenceContextValue {
  const value = useContext(PresenceContext);
  if (!value) {
    throw new Error("usePresence must be used within a PresenceProvider");
  }
  return value;
}

function parseEvent(value: unknown): RadioPresenceEvent | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value) as RadioPresenceEvent;
    if (typeof parsed?.type !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}
