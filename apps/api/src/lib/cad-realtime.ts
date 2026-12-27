import type { WebSocket } from "@fastify/websocket";

import { seesBoard, type CadAccess } from "./cad-access";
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

/** Sockets whose member may read units and calls. The others only hear about access. */
const boardReaders = new WeakSet<WebSocket>();

/** Keep a socket subscribed while its member can open the CAD. */
export function subscribeCadRealtime(socket: WebSocket, resolveAccess: () => Promise<CadAccess>) {
  return subscribers.add(socket, async () => {
    const cad = await resolveAccess();
    if (seesBoard(cad)) boardReaders.add(socket);
    else boardReaders.delete(socket);
    return cad.canAccess;
  });
}
export const recheckCadSubscribers = subscribers.recheck;

export function sendCadRealtime(socket: WebSocket, event: CadRealtimeEvent) {
  if (socket.readyState !== socket.OPEN) {
    return;
  }
  socket.send(JSON.stringify(event));
}

export function broadcastCadRealtime(event: CadRealtimeEvent) {
  for (const socket of subscribers.sockets()) {
    if (event.type === "access.changed" || boardReaders.has(socket)) {
      sendCadRealtime(socket, event);
    }
  }
}

export function broadcastCadAccessChanged(reason: string) {
  broadcastCadRealtime({
    type: "access.changed",
    reason,
    sentAt: new Date().toISOString()
  });
}
