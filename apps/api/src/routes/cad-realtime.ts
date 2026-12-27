import type { FastifyInstance, FastifyRequest } from "fastify";

import { getCommunityAccess } from "../lib/access";
import { resolveCadAccess } from "../lib/cad-access";
import { requireRequestContext } from "../lib/context";
import { sendCadRealtime, subscribeCadRealtime } from "../lib/cad-realtime";
import { loadCadDispatchSnapshot } from "./cad-dispatch";

export async function registerCadRealtimeRoutes(app: FastifyInstance) {
  app.get("/v1/cad/realtime", { websocket: true }, async (socket, request: FastifyRequest) => {
    const subscribed = await subscribeCadRealtime(socket, async () => {
      const access = await getCommunityAccess(await requireRequestContext(request));
      return (await resolveCadAccess(access)).canAccess;
    });
    if (!subscribed) return;

    sendCadRealtime(socket, {
      type: "dispatch.snapshot",
      snapshot: await loadCadDispatchSnapshot(),
      sentAt: new Date().toISOString()
    });
  });
}
