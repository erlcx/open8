import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PanicAlert, RadioParticipant } from "@open8/types";

import { radioRealtimeUrl, type RadioPresenceEvent } from "../../lib/api";
import { radioKeys } from "../../lib/radio";
import { useVoice } from "./voice-context";

interface PresenceContextValue {
  /** Connected participants keyed by channel id (each in exactly one channel). */
  byChannel: Map<string, RadioParticipant[]>;
  /** Everyone calling for help, whoever has waited longest first. */
  panics: PanicAlert[];
  /** False while the list of people may be out of date. */
  connected: boolean;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

/** Reconnect backoff schedule (ms) for the presence WebSocket. */
const RECONNECT_BACKOFF = [1_000, 2_000, 4_000, 8_000];
/** The close code the API uses for someone who is signed out or lost access. */
const ACCESS_REFUSED = 1008;

export function PresenceProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { engine } = useVoice();
  const [participants, setParticipants] = useState<Map<string, RadioParticipant>>(new Map());
  const [panics, setPanics] = useState<PanicAlert[]>([]);
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      socket = new WebSocket(radioRealtimeUrl());

      socket.onopen = () => setConnected(true);

      socket.onmessage = (event) => {
        const message = parseEvent(event.data);
        if (!message) return;

        // Only a message proves we were let in: a refusal also opens the socket first.
        attempt = 0;
        switch (message.type) {
          case "panics.updated":
            setPanics(message.panics);
            break;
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
          case "member.moved":
            engine.followMove(message);
            break;
          case "access.changed":
            // The server changes or ends the live connection itself.
            void queryClient.invalidateQueries({ queryKey: radioKeys.scope });
            break;
        }
      };

      socket.onclose = (event) => {
        setConnected(false);
        if (stopped) return;
        // Refused: ask again what we may see. Without access this workspace goes away, and
        // the retries with it.
        if (event.code === ACCESS_REFUSED) {
          void queryClient.invalidateQueries({ queryKey: radioKeys.scope });
          void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
        }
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
    list.sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true }));
  }

  return (
    <PresenceContext.Provider value={{ byChannel, panics, connected }}>
      {children}
    </PresenceContext.Provider>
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
