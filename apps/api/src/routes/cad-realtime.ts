import type { FastifyInstance, FastifyRequest } from "fastify";

import { getCommunityAccess } from "../lib/access";
import { resolveCadAccess } from "../lib/cad-access";
import { requireRequestContext } from "../lib/context";
import { sendCadRealtime, subscribeCadRealtime } from "../lib/cad-realtime";
import { loadCadDispatchSnapshot } from "./cad-dispatch";

export async function registerCadRealtimeRoutes(app: FastifyInstance) {
  app.get("/v1/cad/realtime", { websocket: true }, async (socket, request: FastifyRequest) => {
    try {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const cad = await resolveCadAccess(access);

      if (!cad.canAccess) {
        socket.close(1008, "CAD access required");
        return;
      }
    } catch (err) {
      request.log.warn({ err }, "CAD realtime access check failed");
      socket.close(1008, "CAD access required");
      return;
    }

    const unsubscribe = subscribeCadRealtime(socket);
    socket.on("close", unsubscribe);

    sendCadRealtime(socket, {
      type: "dispatch.snapshot",
      snapshot: await loadCadDispatchSnapshot(),
      sentAt: new Date().toISOString()
    });
  });
}
