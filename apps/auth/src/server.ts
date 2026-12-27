import "./lib/load-env";
import Fastify from "fastify";
import cors from "@fastify/cors";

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

app.addHook("preHandler", async (request, reply) => {
  if (request.url.startsWith("/session")) {
    await sessionRateLimit(request, reply);
    return;
  }

  if (
    request.url.startsWith("/login") ||
    request.url.startsWith("/dev/login") ||
    request.url.startsWith("/desktop/login") ||
    request.url.startsWith("/callback") ||
    request.url.startsWith("/logout") ||
    request.url.startsWith("/link/discord")
  ) {
    await authRateLimit(request, reply);
  }
});

await registerAuthRoutes(app);
await registerDiscordLinkRoutes(app);
await registerHealthRoutes(app);

app.listen({
  host: "0.0.0.0",
  port: env.port
});
