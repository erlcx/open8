import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { pool } from "@open8/db";

import { env } from "./lib/env";
import { requireRequestContext } from "./lib/context";
import { ApiError, conflict, forbidden, notFound, sendApiError, validationError } from "./lib/errors";
import { blockProductsThatAreOff } from "./lib/products";
import { authSensitiveRateLimit, writeHeavyRateLimit } from "./lib/rate-limit";
import { registerCommunityRoutes } from "./routes/community";
import { registerDepartmentRoutes } from "./routes/departments";
import { registerHomeRoutes } from "./routes/home";
import { registerJoinRoutes } from "./routes/join";
import { registerMemberRoutes } from "./routes/members";
import { registerActivityRoutes } from "./routes/activity";
import { registerLeaveRoutes } from "./routes/leave";
import { registerWarningRoutes } from "./routes/warnings";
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
import { registerCadActivityRoutes } from "./routes/cad-activity";
import { registerPanicRoutes } from "./routes/panic";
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
    allowedHeaders: ["Content-Type", "Authorization", "x-open8-view-as"]
  });

  await app.register(websocket);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return sendApiError(reply, error);
    }

    const known = clientError(error);
    if (known) {
      return sendApiError(reply, known);
    }

    app.log.error(error);

    return reply.status(500).send({
      error: {
        code: "internal_error",
        message: "Unexpected server error"
      }
    });
  });

  // Cookies also travel with requests that sites on sibling subdomains make. Browsers
  // always name the origin on writes and WebSockets; other services don't send one.
  app.addHook("onRequest", async (request) => {
    const { origin, upgrade } = request.headers;
    const reads = ["GET", "HEAD", "OPTIONS"].includes(request.method) && !upgrade;
    if (origin && !reads && !env.corsOrigins.includes(origin)) {
      throw forbidden("This request came from another site");
    }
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
      service: "open8-api",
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
  await registerActivityRoutes(app);
  await registerLeaveRoutes(app);
  await registerWarningRoutes(app);
  await registerJoinRoutes(app);
  await registerHomeRoutes(app);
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
  await registerPanicRoutes(app);
  await registerCadActivityRoutes(app);
  await registerRadioRoutes(app);
  await registerRadioConnectRoutes(app);
  await registerRadioRealtimeRoutes(app);
  await registerStatusRoutes(app);

  return app;
}

/** Errors from Fastify and Postgres that mean the request was wrong, not the server. */
function clientError(error: unknown): ApiError | null {
  const { statusCode, message } = error as { statusCode?: number; message?: string };
  if (statusCode && statusCode >= 400 && statusCode < 500) {
    return validationError(message ?? "The request couldn't be read");
  }
  // Drizzle wraps what the driver threw.
  const cause = (error as { cause?: { code?: string } }).cause ?? (error as { code?: string });
  switch (cause.code) {
    case "22P02": // Not a UUID, so no row can have it.
      return notFound();
    case "23505":
      return conflict("That already exists");
    default:
      return null;
  }
}
