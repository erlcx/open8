import "./lib/load-env";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { closeOnSignal, isWriteFromAnotherSite } from "@open8/service-config/server";

import { env } from "./lib/env";
import { authRateLimit, sessionRateLimit } from "./lib/rate-limit";
import { registerAuthRoutes } from "./routes/auth";
import { registerDiscordLinkRoutes } from "./routes/discord-link";
import { registerHealthRoutes } from "./routes/health";

const app = Fastify({
  logger: true,
  trustProxy: "loopback"
});

await app.register(cors, {
  origin: env.corsOrigins,
  credentials: true
});

app.addHook("onRequest", async (request, reply) => {
  if (isWriteFromAnotherSite(request)) {
    return reply
      .status(403)
      .send({ error: { code: "forbidden", message: "This request came from another site" } });
  }
});

// By route, because the raw URL can spell the same path in many ways.
app.addHook("preHandler", async (request, reply) => {
  const route = request.routeOptions.url ?? "";
  if (route === "/health" || route.startsWith("/internal/")) return;
  return route === "/session" ? sessionRateLimit(request, reply) : authRateLimit(request, reply);
});

await registerAuthRoutes(app);
await registerDiscordLinkRoutes(app);
await registerHealthRoutes(app);

app.listen({
  host: "0.0.0.0",
  port: env.port
});

closeOnSignal(() => app.close());
