import type { WebSocket } from "@fastify/websocket";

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

const subscribers = new Set<WebSocket>();

export function subscribeCadRealtime(socket: WebSocket) {
  subscribers.add(socket);
  return () => void subscribers.delete(socket);
}

export function sendCadRealtime(socket: WebSocket, event: CadRealtimeEvent) {
  if (socket.readyState !== socket.OPEN) {
    return;
  }
  socket.send(JSON.stringify(event));
}

export function broadcastCadRealtime(event: CadRealtimeEvent) {
  for (const socket of subscribers) {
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
