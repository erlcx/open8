import type { WebSocket } from "@fastify/websocket";

import { createSocketGroup } from "./socket-group";

export type CadRealtimeEvent =
  | {
      type: "dispatch.snapshot";
      snapshot: unknown;
      sentAt: string;
    }
  | {
      type: "dispatch.updated";
      snapshot: unknown;
      sentAt: string;
    }
  | {
      type: "access.changed";
      reason: string;
      sentAt: string;
    };

const subscribers = createSocketGroup("CAD access required");

export const subscribeCadRealtime = subscribers.add;
export const recheckCadSubscribers = subscribers.recheck;

export function sendCadRealtime(socket: WebSocket, event: CadRealtimeEvent) {
  if (socket.readyState !== socket.OPEN) {
    return;
  }
  socket.send(JSON.stringify(event));
}

export function broadcastCadRealtime(event: CadRealtimeEvent) {
  for (const socket of subscribers.sockets()) {
    sendCadRealtime(socket, event);
  }
}

export function broadcastCadAccessChanged(reason: string) {
  broadcastCadRealtime({
    type: "access.changed",
    reason,
    sentAt: new Date().toISOString()
  });
}
