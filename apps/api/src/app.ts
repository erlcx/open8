import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { pool } from "@openten8/db";

import { env } from "./lib/env";
import { requireRequestContext } from "./lib/context";
import { ApiError, sendApiError } from "./lib/errors";
import { blockProductsThatAreOff } from "./lib/products";
import { authSensitiveRateLimit, writeHeavyRateLimit } from "./lib/rate-limit";
import { registerCommunityRoutes } from "./routes/community";
import { registerDepartmentRoutes } from "./routes/departments";
import { registerMemberRoutes } from "./routes/members";
import { registerRankRoutes } from "./routes/ranks";
import { registerRecordSchemaRoutes } from "./routes/record-schemas";
import { registerDatasetRoutes } from "./routes/datasets";
import { registerTemplateRoutes } from "./routes/templates";
import { registerCharacterRoutes } from "./routes/characters";
import { registerVehicleRoutes } from "./routes/vehicles";
import { registerLicenseRoutes } from "./routes/licenses";
import { registerRecordRoutes } from "./routes/records";
import { registerApplicationRoutes } from "./routes/applications";
import { registerDocumentRoutes } from "./routes/documents";
import { registerAnnouncementRoutes } from "./routes/announcements";
import { registerAuditRoutes } from "./routes/audit";
import { registerMediaRoutes } from "./routes/media";
import { registerDiscordRoutes } from "./routes/discord";
import { registerInternalDiscordRoutes } from "./routes/internal-discord";
import { registerInternalDiscordSyncRoutes } from "./routes/internal-discord-sync";
import { registerInternalAuthRoutes } from "./routes/internal-auth";
import { registerIntegrationRoutes } from "./routes/integrations";
import { registerInternalIntegrationRoutes } from "./routes/internal-integrations";
import { registerCadRoutes } from "./routes/cad";
import { registerCadRecordRoutes } from "./routes/cad-records";
import { registerCadDispatchRoutes } from "./routes/cad-dispatch";
import { registerCadBoloRoutes } from "./routes/cad-bolos";
import { registerCadSearchRoutes } from "./routes/cad-search";
import { registerCadFireRoutes } from "./routes/cad-fire";
import { registerCadHistoryRoutes } from "./routes/cad-history";
import { registerCadRealtimeRoutes } from "./routes/cad-realtime";
import { registerCadLayoutRoutes } from "./routes/cad-layouts";
import { registerCadActivityRoutes } from "./routes/cad-activity";
import { registerRadioRoutes } from "./routes/radio";
import { registerRadioConnectRoutes } from "./routes/radio-connect";
import { registerRadioRealtimeRoutes } from "./routes/radio-realtime";
import { registerStatusRoutes } from "./routes/status";
import { radioLivekitHealth } from "./lib/livekit";

interface BuildAppOptions {
  logger?: FastifyServerOptions["logger"];
  /** Runs before any route is registered, so tests can observe every route. */
  prepare?: (app: FastifyInstance) => void;
}

/** The API with every route registered, not yet listening. */
export async function buildApp(options: BuildAppOptions = {}) {
  const app = Fastify({ logger: options.logger ?? true, trustProxy: "loopback" });
  options.prepare?.(app);

  await app.register(cors, {
    origin: env.corsOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-openten8-view-as"]
  });

  await app.register(websocket);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return sendApiError(reply, error);
    }

    app.log.error(error);

    return reply.status(500).send({
      error: {
        code: "internal_error",
        message: "Unexpected server error"
      }
    });
  });

  app.addHook("preHandler", async (request, reply) => {
    // Internal server-to-server routes are secret-gated, not IP rate limited.
    if (request.url.startsWith("/internal/")) {
      return;
    }
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      await writeHeavyRateLimit(request, reply);
    }
  });

  app.addHook("preHandler", blockProductsThatAreOff);

  app.get("/health", async () => {
    await pool.query("select 1");
    // LiveKit connectivity is probed without leaking the key/secret (see the lib).
    const livekit = await radioLivekitHealth();

    return {
      ok: true,
      service: "openten8-api",
      database: "ok",
      livekit
    };
  });

  app.get("/v1/me", { preHandler: authSensitiveRateLimit }, async (request) => {
    const context = await requireRequestContext(request);

    return {
      user: context.authUser,
      account: context.account
    };
  });

  await registerCommunityRoutes(app);
  await registerDepartmentRoutes(app);
  await registerMemberRoutes(app);
  await registerRankRoutes(app);
  await registerRecordSchemaRoutes(app);
  await registerDatasetRoutes(app);
  await registerTemplateRoutes(app);
  await registerCharacterRoutes(app);
  await registerVehicleRoutes(app);
  await registerLicenseRoutes(app);
  await registerRecordRoutes(app);
  await registerApplicationRoutes(app);
  await registerDocumentRoutes(app);
  await registerAnnouncementRoutes(app);
  await registerAuditRoutes(app);
  await registerMediaRoutes(app);
  await registerDiscordRoutes(app);
  await registerInternalDiscordRoutes(app);
  await registerInternalDiscordSyncRoutes(app);
  await registerInternalAuthRoutes(app);
  await registerIntegrationRoutes(app);
  await registerInternalIntegrationRoutes(app);
  await registerCadRoutes(app);
  await registerCadRecordRoutes(app);
  await registerCadDispatchRoutes(app);
  await registerCadBoloRoutes(app);
  await registerCadSearchRoutes(app);
  await registerCadFireRoutes(app);
  await registerCadHistoryRoutes(app);
  await registerCadRealtimeRoutes(app);
  await registerCadLayoutRoutes(app);
  await registerCadActivityRoutes(app);
  await registerRadioRoutes(app);
  await registerRadioConnectRoutes(app);
  await registerRadioRealtimeRoutes(app);
  await registerStatusRoutes(app);

  return app;
}
