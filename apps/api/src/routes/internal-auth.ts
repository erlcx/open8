import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, gt, isNull, lt, ne } from "drizzle-orm";
import { isInternalSecret } from "@open8/service-config";
import { db, ensurePlatformAccountForAuthUser, recordAuditLog, schema } from "@open8/db";

import { findCommunity } from "../lib/access";
import { env } from "../lib/env";
import { conflict, unauthorized, validationError } from "../lib/errors";
import { claimInvitation } from "./join";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw validationError(`${field} is required`);
  }
  return value.trim();
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function resolveToken(token: string) {
  const session = await db.query.session.findFirst({
    where: and(eq(schema.session.tokenHash, hashToken(token)), gt(schema.session.expiresAt, new Date()))
  });
  if (!session) return null;
  const user = await db.query.user.findFirst({ where: eq(schema.user.id, session.userId) });
  if (!user) {
    await db.delete(schema.session).where(eq(schema.session.id, session.id));
    return null;
  }
  return { session, user };
}

/**
 * Uploaded images are public files, so not everyone signed in may store them: active
 * members, the owner while setting the site up, and people a form asks for an image.
 */
async function canUpload(robloxUserId: string): Promise<boolean> {
  const community = await findCommunity();
  if (!community) return env.ownerRobloxId !== "" && robloxUserId === env.ownerRobloxId;

  const [membership] = await db
    .select({ status: schema.communityMemberships.status })
    .from(schema.communityMemberships)
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .where(eq(schema.platformAccounts.userId, robloxUserId));
  if (membership?.status === "active") return true;
  if (membership && membership.status !== "removed") return false;
  if (community.accessMode !== "application") return false;

  const [imageQuestion] = await db
    .select({ id: schema.recordFieldDefinitions.id })
    .from(schema.recordFieldDefinitions)
    .innerJoin(
      schema.applicationForms,
      eq(schema.recordFieldDefinitions.targetId, schema.applicationForms.id)
    )
    .where(
      and(
        eq(schema.recordFieldDefinitions.recordType, "application_form"),
        eq(schema.recordFieldDefinitions.type, "image"),
        eq(schema.applicationForms.kind, "community"),
        eq(schema.applicationForms.status, "open"),
        isNull(schema.applicationForms.archivedAt)
      )
    )
    .limit(1);
  return imageQuestion !== undefined;
}

export async function registerInternalAuthRoutes(app: FastifyInstance) {
  await app.register(async (internal) => {
    internal.addHook("preHandler", async (request) => {
      if (!isInternalSecret(request.headers["x-internal-secret"])) {
        throw unauthorized("Invalid internal secret");
      }
    });

    internal.get("/internal/auth/users/:id", async (request) => {
      const { id } = request.params as { id: string };
      return { user: (await db.query.user.findFirst({ where: eq(schema.user.id, id) })) ?? null };
    });

    internal.get("/internal/auth/users/:id/can-upload", async (request) => {
      const { id } = request.params as { id: string };
      return { allowed: await canUpload(id) };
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
        userId: user.id,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        ipAddress: typeof body.ipAddress === "string" ? body.ipAddress : null,
        userAgent: typeof body.userAgent === "string" ? body.userAgent : null
      };
      // Signing in has to work even when the invitation doesn't.
      await claimInvitation(account, request.log).catch((err) =>
        request.log.error({ err }, "couldn't use an invitation")
      );
      const token = randomBytes(32).toString("hex");
      await db.delete(schema.session).where(lt(schema.session.expiresAt, new Date()));
      await db.insert(schema.session).values({ ...session, tokenHash: hashToken(token) });
      return { user, account, session: { ...session, token } };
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
        await db.delete(schema.session).where(eq(schema.session.tokenHash, hashToken(body.token)));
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
      if (!resolved) return { accountId: null, unlinkedDiscordUserId: null };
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
      if (discordUserId) {
        // Discord commands act as the linked member, so an account belongs to one person.
        const taken = await db.query.platformAccounts.findFirst({
          where: and(
            eq(schema.platformAccounts.discordUserId, discordUserId),
            ne(schema.platformAccounts.id, account.id)
          )
        });
        if (taken) throw conflict("That Discord account is already linked to someone else");
      }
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
      return {
        accountId: account.id,
        unlinkedDiscordUserId:
          account.discordUserId === discordUserId ? null : account.discordUserId
      };
    });
  });
}
