import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { LiveServerState } from "@openten8/types";

import { assertCadAccess } from "../lib/cad-access";
import { env } from "../lib/env";
import { getLiveState, subscribeLive } from "../live/store";

const HEARTBEAT_MS = 25_000;

/**
 * CORS for the hijacked SSE response. `@fastify/cors` only decorates normal
 * replies, so the stream must set the headers itself. EventSource sends cookies
 * (`withCredentials`), which requires an explicit origin (not `*`) + credentials.
 */
function corsHeaders(request: FastifyRequest): Record<string, string> {
  const origin = request.headers.origin;
  if (origin && env.corsOrigins.includes(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      Vary: "Origin"
    };
  }
  return {};
}

/**
 * The live read API the CAD consumes: a one-shot snapshot for initial load and an
 * SSE stream pushing every poller/webhook update. Both enforce CAD
 * access via the platform API resolver ({@link assertCadAccess}). This is the live
 * mechanism the dispatch board + live map build on — the state is real (polled),
 * never faked.
 */
export async function registerLiveRoutes(app: FastifyInstance) {
  app.get("/v1/live/snapshot", async (request: FastifyRequest) => {
    await assertCadAccess(request);
    return { state: getLiveState() };
  });

  app.get("/v1/live", async (request: FastifyRequest, reply: FastifyReply) => {
    // Enforce access BEFORE hijacking, so a thrown 401/403 goes through the
    // normal error handler instead of a half-open stream.
    await assertCadAccess(request);

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...corsHeaders(request)
    });

    // Initial snapshot (null until the first poll).
    raw.write(`data: ${JSON.stringify(getLiveState())}\n\n`);

    const send = (state: LiveServerState) => {
      raw.write(`data: ${JSON.stringify(state)}\n\n`);
    };
    const unsubscribe = subscribeLive(send);
    const heartbeat = setInterval(() => raw.write(": ping\n\n"), HEARTBEAT_MS);

    request.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });
}
