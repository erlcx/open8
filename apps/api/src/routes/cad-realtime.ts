import type { FastifyInstance, FastifyRequest } from "fastify";

import { getCommunityAccess } from "../lib/access";
import { resolveCadAccess } from "../lib/cad-access";
import { requireRequestContext } from "../lib/context";
import { sendCadRealtime, subscribeCadRealtime } from "../lib/cad-realtime";
import { loadCadSnapshotFor } from "./cad-dispatch";

export async function registerCadRealtimeRoutes(app: FastifyInstance) {
  app.get("/v1/cad/realtime", { websocket: true }, async (socket, request: FastifyRequest) => {
    const resolveAccess = async () =>
      resolveCadAccess(await getCommunityAccess(await requireRequestContext(request)));
    if (!(await subscribeCadRealtime(socket, resolveAccess))) return;

    sendCadRealtime(socket, {
      type: "dispatch.snapshot",
      snapshot: await loadCadSnapshotFor(await resolveAccess()),
      sentAt: new Date().toISOString()
    });
  });
}
