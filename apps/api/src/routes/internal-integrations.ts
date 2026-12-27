import type { FastifyInstance } from "fastify";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { isInternalSecret } from "@open8/service-config";

import { findCommunity } from "../lib/access";
import { unauthorized, validationError } from "../lib/errors";

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw validationError(`${field} is required`);
  }
  return value.trim();
}

export async function registerInternalIntegrationRoutes(app: FastifyInstance) {
  await app.register(async (internal) => {
    internal.addHook("preHandler", async (request) => {
      if (!isInternalSecret(request.headers["x-internal-secret"])) {
        throw unauthorized("Invalid internal secret");
      }
    });

    internal.get("/internal/integrations/poll-targets", async () => {
      // Live game data is only shown in the CAD.
      const community = await findCommunity();
      if (!community?.cadEnabled) return { connections: [] };

      const connections = await db
        .select()
        .from(schema.gameConnections)
        .where(
          and(
            eq(schema.gameConnections.provider, "erlc"),
            ne(schema.gameConnections.status, "disconnected"),
            isNotNull(schema.gameConnections.credentials),
            isNull(schema.gameConnections.archivedAt)
          )
        );
      return { connections };
    });

    internal.get("/internal/integrations/connection", async () => {
      const connection = await db.query.gameConnections.findFirst({
        where: and(
          eq(schema.gameConnections.provider, "erlc"),
          ne(schema.gameConnections.status, "disconnected"),
          isNull(schema.gameConnections.archivedAt)
        )
      });
      return { connection: connection ?? null };
    });

    internal.post("/internal/integrations/connections/:id/health", async (request) => {
      const { id } = request.params as { id: string };
      const body = (request.body ?? {}) as Record<string, unknown>;
      const status = requiredString(body.status, "status");
      if (status !== "connected" && status !== "error") {
        throw validationError("status must be connected or error");
      }
      const now = new Date();
      await db
        .update(schema.gameConnections)
        .set({
          status,
          lastError: typeof body.error === "string" ? body.error : null,
          lastSyncedAt: status === "connected" ? now : undefined,
          updatedAt: now
        })
        .where(
          and(
            eq(schema.gameConnections.id, id),
            // A poll that was under way during a disconnect reports afterwards.
            ne(schema.gameConnections.status, "disconnected")
          )
        );
      return { ok: true };
    });
  });
}
