import "./lib/load-env";
import Fastify from "fastify";
import cors from "@fastify/cors";

import { env } from "./lib/env";
import { ApiError, sendApiError } from "./lib/errors";
import { requireRequestContext } from "./lib/session";
import { registerInternalConnectionRoutes } from "./routes/internal-connections";
import { registerLiveRoutes } from "./routes/live";
import { registerWebhookRoutes } from "./routes/webhooks";
import { startPoller } from "./poll/poller";

const app = Fastify({ logger: true, trustProxy: "loopback" });

await app.register(cors, {
  origin: env.corsOrigins,
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
});

// Every /internal route is server-to-server only: gated by the shared secret.
app.addHook("preHandler", async (request, reply) => {
  if (!request.url.startsWith("/internal/")) {
    return;
  }
  if (request.headers["x-internal-secret"] !== env.internalSecret) {
    return reply
      .status(401)
      .send({ error: { code: "unauthorized", message: "Invalid internal secret" } });
  }
});

app.setErrorHandler((error, _request, reply) => {
  if (error instanceof ApiError) {
    return sendApiError(reply, error);
  }

  app.log.error(error);

  return reply
    .status(500)
    .send({ error: { code: "internal_error", message: "Unexpected server error" } });
});

/** Public liveness probe. */
app.get("/health", async () => ({
  ok: true,
  service: "openten8-integrations"
}));

/**
 * Server-to-server readiness handshake: lets the API/CAD confirm the integrations
 * service is reachable AND the shared internal secret matches before connection
 * management and live transport rely on it. Gated by the /internal
 * secret preHandler above.
 */
app.get("/internal/health", async () => ({
  ok: true,
  service: "openten8-integrations"
}));

/**
 * Session-authed identity echo. Proves the shared auth-session context: the CAD's
 * live read/stream routes build on this to enforce CAD access.
 */
app.get("/v1/me", async (request) => {
  const context = await requireRequestContext(request);

  return {
    user: context.authUser,
    account: context.account
  };
});

// Game connection ops (secret-gated) + the public, signature-verified webhook +
// the CAD-access-gated live read/stream.
await registerInternalConnectionRoutes(app);
await registerLiveRoutes(app);
await registerWebhookRoutes(app);

// Start the live poller.
startPoller(app.log);

app.listen({
  host: "0.0.0.0",
  port: env.port
});
