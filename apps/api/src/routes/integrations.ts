import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { blocked, forbidden, notFound, validationError } from "../lib/errors";
import { writeAudit } from "../lib/audit";
import { prepareErlcKey, testGameConnection } from "../lib/game-integration";

interface ConnectionParams {
  connectionId: string;
}

type GameConnection = typeof schema.gameConnections.$inferSelect;

function requireManageIntegrations(access: Awaited<ReturnType<typeof getCommunityAccess>>) {
  if (!hasCommunityPermission(access.subject, "cms.integrations.manage")) {
    throw forbidden();
  }
}

/** Client-safe view: never expose the encrypted `credentials` blob. */
function toSafeView(row: GameConnection) {
  const settings =
    row.settings && typeof row.settings === "object" && !Array.isArray(row.settings)
      ? (row.settings as Record<string, unknown>)
      : {};
  const authorizationUrl =
    typeof settings.erlcAuthorizationUrl === "string" ? settings.erlcAuthorizationUrl : null;

  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    configured: row.credentials != null,
    keyHint: row.keyHint,
    settings,
    authorizationUrl,
    lastError: row.lastError,
    lastSyncedAt: row.lastSyncedAt,
    lastEventAt: row.lastEventAt,
    lastCommandAt: row.lastCommandAt,
    connectedByAccountId: row.connectedByAccountId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

async function ensureConnection(connectionId: string) {
  const connection = await db.query.gameConnections.findFirst({
    where: and(
      eq(schema.gameConnections.id, connectionId),
      isNull(schema.gameConnections.archivedAt)
    )
  });
  if (!connection) {
    throw notFound("Game connection was not found");
  }
  return connection;
}

export async function registerIntegrationRoutes(app: FastifyInstance) {
  // List the community's game connections (safe views).
  app.get(
    "/v1/integrations",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageIntegrations(access);

      const rows = await db
        .select()
        .from(schema.gameConnections)
        .where(isNull(schema.gameConnections.archivedAt));

      return { connections: rows.map(toSafeView) };
    }
  );

  // Connect a game server: verify the key, store its ciphertext, mark connected.
  app.post(
    "/v1/integrations",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageIntegrations(access);

      const body = (request.body ?? {}) as {
        provider?: unknown;
        serverKey?: unknown;
        settings?: unknown;
      };
      const provider = body.provider === undefined || body.provider === "erlc" ? "erlc" : body.provider;
      if (provider !== "erlc") {
        throw validationError("Only the erlc provider is supported right now");
      }
      const serverKey = typeof body.serverKey === "string" ? body.serverKey.trim() : "";
      if (!serverKey) {
        throw validationError("serverKey is required");
      }
      const settings =
        body.settings && typeof body.settings === "object"
          ? (body.settings as Record<string, unknown>)
          : {};

      let prepared;
      try {
        prepared = await prepareErlcKey(serverKey);
      } catch (err) {
        request.log.error({ err }, "integrations prepare call failed");
        throw blocked("Couldn't reach the integration service to verify the key. Try again shortly.");
      }
      if (!prepared.ok) {
        throw validationError(prepared.error || "That server key was rejected by ER:LC.");
      }

      const existing = await db.query.gameConnections.findFirst({
        where: eq(schema.gameConnections.provider, "erlc")
      });

      const now = new Date();
      const nextSettings = {
        ...settings,
        ...(prepared.server.internalServerId
          ? { erlcInternalServerId: prepared.server.internalServerId }
          : {}),
        ...(prepared.server.authorizationUrl
          ? { erlcAuthorizationUrl: prepared.server.authorizationUrl }
          : {})
      };
      const values = {
        provider: "erlc" as const,
        status: "connected" as const,
        credentials: prepared.encrypted,
        keyHint: prepared.hint,
        settings: nextSettings,
        connectedByAccountId: context.account.id,
        lastError: null,
        lastSyncedAt: now,
        lastEventAt: null,
        lastCommandAt: null,
        archivedAt: null,
        archivedByAccountId: null,
        updatedAt: now
      };

      let saved: GameConnection;
      if (existing) {
        [saved] = await db
          .update(schema.gameConnections)
          .set(values)
          .where(eq(schema.gameConnections.id, existing.id))
          .returning();
      } else {
        [saved] = await db.insert(schema.gameConnections).values(values).returning();
      }

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "integration",
        action: "integration.connected",
        objectType: "game_connection",
        objectId: saved.id,
        metadata: { provider: "erlc", server: prepared.server, reconnected: Boolean(existing) }
      });

      return { connection: toSafeView(saved), server: prepared.server };
    }
  );

  // Rotate the stored server key.
  app.put(
    "/v1/integrations/:connectionId/key",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageIntegrations(access);
      const connection = await ensureConnection(request.params.connectionId);

      const body = (request.body ?? {}) as { serverKey?: unknown };
      const serverKey = typeof body.serverKey === "string" ? body.serverKey.trim() : "";
      if (!serverKey) {
        throw validationError("serverKey is required");
      }

      let prepared;
      try {
        prepared = await prepareErlcKey(serverKey);
      } catch (err) {
        request.log.error({ err }, "integrations prepare call failed");
        throw blocked("Couldn't reach the integration service to verify the key. Try again shortly.");
      }
      if (!prepared.ok) {
        throw validationError(prepared.error || "That server key was rejected by ER:LC.");
      }

      const now = new Date();
      const currentSettings =
        connection.settings && typeof connection.settings === "object" && !Array.isArray(connection.settings)
          ? (connection.settings as Record<string, unknown>)
          : {};
      const nextSettings = {
        ...currentSettings,
        ...(prepared.server.internalServerId
          ? { erlcInternalServerId: prepared.server.internalServerId }
          : {}),
        ...(prepared.server.authorizationUrl
          ? { erlcAuthorizationUrl: prepared.server.authorizationUrl }
          : {})
      };
      const [saved] = await db
        .update(schema.gameConnections)
        .set({
          credentials: prepared.encrypted,
          keyHint: prepared.hint,
          settings: nextSettings,
          status: "connected",
          lastError: null,
          lastSyncedAt: now,
          updatedAt: now
        })
        .where(eq(schema.gameConnections.id, connection.id))
        .returning();

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "integration",
        action: "integration.key_rotated",
        objectType: "game_connection",
        objectId: connection.id,
        metadata: { provider: connection.provider }
      });

      return { connection: toSafeView(saved), server: prepared.server };
    }
  );

  // Test the stored connection against ER:LC (integrations decrypts + calls).
  app.post(
    "/v1/integrations/:connectionId/test",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageIntegrations(access);
      const connection = await ensureConnection(request.params.connectionId);
      if (!connection.credentials) {
        throw validationError("This connection has no server key to test.");
      }

      try {
        const result = await testGameConnection(connection.credentials);
        const now = new Date();
        await db
          .update(schema.gameConnections)
          .set({
            status: result.ok ? "connected" : "error",
            lastError: result.ok ? null : result.error,
            lastSyncedAt: result.ok ? now : connection.lastSyncedAt,
            updatedAt: now
          })
          .where(
            and(
              eq(schema.gameConnections.id, connection.id),
              ne(schema.gameConnections.status, "disconnected")
            )
          );
        return result;
      } catch (err) {
        request.log.error({ err }, "integrations test call failed");
        throw blocked("Couldn't reach the integration service. Try again shortly.");
      }
    }
  );

  // Disconnect: clear the stored key (the poller skips it) and audit.
  app.post(
    "/v1/integrations/:connectionId/disconnect",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageIntegrations(access);
      const connection = await ensureConnection(request.params.connectionId);

      await db
        .update(schema.gameConnections)
        .set({
          status: "disconnected",
          credentials: null,
          keyHint: null,
          lastError: null,
          updatedAt: new Date()
        })
        .where(eq(schema.gameConnections.id, connection.id));

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "integration",
        action: "integration.disconnected",
        objectType: "game_connection",
        objectId: connection.id,
        metadata: { provider: connection.provider }
      });

      return { ok: true };
    }
  );

  // Update non-secret connection settings (e.g. poll-interval override).
  app.patch(
    "/v1/integrations/:connectionId/settings",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageIntegrations(access);
      const connection = await ensureConnection(request.params.connectionId);

      const body = (request.body ?? {}) as { settings?: unknown };
      if (!body.settings || typeof body.settings !== "object") {
        throw validationError("settings must be an object");
      }
      const settings = { ...(connection.settings ?? {}), ...(body.settings as Record<string, unknown>) };

      const [saved] = await db
        .update(schema.gameConnections)
        .set({ settings, updatedAt: new Date() })
        .where(eq(schema.gameConnections.id, connection.id))
        .returning();

      return { connection: toSafeView(saved) };
    }
  );
}
