import type { FastifyInstance } from "fastify";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { isInternalSecret } from "@open8/service-config";

import { findCommunity } from "../lib/access";
import { unauthorized, validationError } from "../lib/errors";
import { runMemberCommand } from "../lib/game-commands";
import { requireUuid } from "../lib/parse";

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

    /**
     * The game told the integrations service about something. `command` is there when it
     * was a member typing in chat; `reply` is what to tell them.
     */
    internal.post("/internal/integrations/connections/:id/event", async (request) => {
      const { id } = request.params as { id: string };
      const { command } = (request.body ?? {}) as { command?: Record<string, unknown> };
      const now = new Date();
      const [connection] = await db
        .update(schema.gameConnections)
        .set({ lastEventAt: now, ...(command ? { lastCommandAt: now } : {}) })
        .where(
          and(
            eq(schema.gameConnections.id, requireUuid(id, "id")),
            ne(schema.gameConnections.status, "disconnected"),
            isNull(schema.gameConnections.archivedAt)
          )
        )
        .returning({ id: schema.gameConnections.id });
      if (!connection || !command) return { reply: null };

      const place = (command.place ?? {}) as Record<string, unknown>;
      const word = (value: unknown) => (typeof value === "string" ? value : undefined);
      const reply = await runMemberCommand(
        {
          robloxId: requiredString(command.robloxId, "robloxId"),
          text: requiredString(command.text, "text"),
          place: {
            postal: word(place.postal),
            street: word(place.street),
            building: word(place.building)
          }
        },
        request.log
      );
      return { reply };
    });
  });
}
