import type { WebSocket } from "@fastify/websocket";

import { ApiError } from "./errors";

const RECHECK_MS = 60_000;

/**
 * Open WebSockets that were let in by `allowed`, which is asked again whenever
 * `recheck` runs and every minute, so someone who signs out or loses access is
 * disconnected. A refusal can also be thrown, as the access helpers do.
 */
export function createSocketGroup(refusal: string) {
  const members = new Map<WebSocket, () => Promise<boolean>>();

  async function check(socket: WebSocket, allowed: () => Promise<boolean>) {
    // Other errors, like the auth service restarting, don't disconnect someone already in.
    const ok = await allowed().catch(
      (error) => members.has(socket) && !(error instanceof ApiError && error.statusCode < 500)
    );
    if (ok) return true;
    members.delete(socket);
    socket.close(1008, refusal);
    return false;
  }

  async function recheck() {
    await Promise.all([...members].map(([socket, allowed]) => check(socket, allowed)));
  }
  setInterval(() => void recheck(), RECHECK_MS).unref();

  return {
    sockets: () => members.keys(),
    recheck,
    /** Resolves to whether the socket was let in and is still open. */
    async add(socket: WebSocket, allowed: () => Promise<boolean>) {
      if (!(await check(socket, allowed)) || socket.readyState !== socket.OPEN) return false;
      members.set(socket, allowed);
      socket.on("close", () => members.delete(socket));
      return true;
    }
  };
}
