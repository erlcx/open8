import "./lib/load-env";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { isInternalSecret } from "@open8/service-config";
import { closeOnSignal } from "@open8/service-config/server";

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
  service: "open8-integrations"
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

// Server-to-server only. The hook covers everything registered here, however its URL is spelled.
await app.register(async (internal) => {
  internal.addHook("preHandler", async (request, reply) => {
    if (!isInternalSecret(request.headers["x-internal-secret"])) {
      return reply
        .status(401)
        .send({ error: { code: "unauthorized", message: "Invalid internal secret" } });
    }
  });

  /** Lets the API confirm the service is reachable and the shared secret matches. */
  internal.get("/internal/health", async () => ({
    ok: true,
    service: "open8-integrations"
  }));

  await registerInternalConnectionRoutes(internal);
});

// The public, signature-verified webhook + the CAD-access-gated live read/stream.
await registerLiveRoutes(app);
await registerWebhookRoutes(app);

// Start the live poller.
startPoller(app.log);

app.listen({
  host: "0.0.0.0",
  port: env.port
});

closeOnSignal(() => app.close());
