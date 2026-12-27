import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, gt } from "drizzle-orm";
import { db, ensurePlatformAccountForAuthUser, recordAuditLog, schema } from "@openten8/db";

import { env } from "../lib/env";
import { unauthorized, validationError } from "../lib/errors";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw validationError(`${field} is required`);
  }
  return value.trim();
}

async function resolveToken(token: string) {
  const session = await db.query.session.findFirst({
    where: and(eq(schema.session.token, token), gt(schema.session.expiresAt, new Date()))
  });
  if (!session) return null;
  const user = await db.query.user.findFirst({ where: eq(schema.user.id, session.userId) });
  if (!user) {
    await db.delete(schema.session).where(eq(schema.session.id, session.id));
    return null;
  }
  return { session, user };
}

export async function registerInternalAuthRoutes(app: FastifyInstance) {
  await app.register(async (internal) => {
    internal.addHook("preHandler", async (request) => {
      if (request.headers["x-internal-secret"] !== env.internalSecret) {
        throw unauthorized("Invalid internal secret");
      }
    });

    internal.get("/internal/auth/users/:id", async (request) => {
      const { id } = request.params as { id: string };
      return { user: (await db.query.user.findFirst({ where: eq(schema.user.id, id) })) ?? null };
    });

    internal.post("/internal/auth/login", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const profile = (body.profile ?? {}) as Record<string, unknown>;
      const id = requiredString(profile.id, "profile.id");
      const name = requiredString(profile.name, "profile.name");
      const existing = await db.query.user.findFirst({ where: eq(schema.user.id, id) });
      const image = typeof profile.image === "string" ? profile.image : null;
      const imageSourceUrl =
        typeof profile.imageSourceUrl === "string" ? profile.imageSourceUrl : null;
      const [user] = existing
        ? await db
            .update(schema.user)
            .set({ name, image, imageSourceUrl, updatedAt: new Date() })
            .where(eq(schema.user.id, id))
            .returning()
        : await db
            .insert(schema.user)
            .values({ id, name, image, imageSourceUrl })
            .returning();

      const account = await ensurePlatformAccountForAuthUser({
        id: user.id,
        name: user.name,
        image: user.image,
        robloxUserId: user.id
      });

      const session = {
        id: randomUUID(),
        token: randomBytes(32).toString("hex"),
        userId: user.id,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        ipAddress: typeof body.ipAddress === "string" ? body.ipAddress : null,
        userAgent: typeof body.userAgent === "string" ? body.userAgent : null
      };
      await db.insert(schema.session).values(session);
      return { user, account, session };
    });

    internal.post("/internal/auth/session", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const token = requiredString(body.token, "token");
      const resolved = await resolveToken(token);
      if (!resolved) return { resolved: null };
      const account = await ensurePlatformAccountForAuthUser({
        id: resolved.user.id,
        name: resolved.user.name,
        image: resolved.user.image,
        robloxUserId: resolved.user.id
      });
      return { resolved: { ...resolved, account } };
    });

    internal.post("/internal/auth/logout", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      if (typeof body.token === "string" && body.token) {
        await db.delete(schema.session).where(eq(schema.session.token, body.token));
      }
      return { ok: true };
    });

    internal.post("/internal/auth/audit", async (request) => {
      const body = (request.body ?? {}) as Parameters<typeof recordAuditLog>[0];
      await recordAuditLog(body);
      return { ok: true };
    });

    internal.post("/internal/auth/discord-link", async (request) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const token = requiredString(body.token, "token");
      const resolved = await resolveToken(token);
      if (!resolved) return { accountId: null };
      const account = await ensurePlatformAccountForAuthUser({
        id: resolved.user.id,
        name: resolved.user.name,
        image: resolved.user.image,
        robloxUserId: resolved.user.id
      });
      const discordUserId =
        body.disconnect === true ? null : requiredString(body.discordUserId, "discordUserId");
      const discordUsername =
        body.disconnect === true ? null : requiredString(body.discordUsername, "discordUsername");
      await db
        .update(schema.platformAccounts)
        .set({ discordUserId, discordUsername, updatedAt: new Date() })
        .where(eq(schema.platformAccounts.id, account.id));
      await recordAuditLog({
        actorAccountId: account.id,
        area: "discord",
        action: body.disconnect === true ? "discord.account_unlinked" : "discord.account_linked",
        objectType: "platform_account",
        objectId: account.id,
        metadata: body.disconnect === true ? {} : { discordUserId, discordUsername }
      });
      return { accountId: account.id };
    });
  });
}
