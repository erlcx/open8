import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { blocked, forbidden, notFound, validationError } from "../lib/errors";
import { writeAudit } from "../lib/audit";
import { discordConfigured, env } from "../lib/env";
import { cadLogCategories } from "../lib/discord-notify";
import {
  appliedMappingIds,
  fetchGuildChannels,
  fetchGuildRoles,
  fetchGuildStatus,
  previewCommunitySync,
  startCommunitySync,
  triggerMemberSync
} from "../lib/discord-sync";

interface ConnectionParams {
  connectionId: string;
}
interface MemberParams {
  membershipId: string;
}
interface MappingParams {
  mappingId: string;
}

const STATE_TTL_MS = 10 * 60 * 1000;

function signInstallState(): string {
  const payload = Buffer.from(JSON.stringify({ t: Date.now() })).toString("base64url");
  const signature = createHmac("sha256", env.internalSecret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyInstallState(state: string): boolean {
  const [payload, signature] = state.split(".");
  if (!payload || !signature) {
    return false;
  }
  const expected = createHmac("sha256", env.internalSecret).update(payload).digest("base64url");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return false;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString()) as { t?: number };
    return typeof decoded.t === "number" && Date.now() - decoded.t <= STATE_TTL_MS;
  } catch {
    return false;
  }
}

function requireManageDiscord(access: Awaited<ReturnType<typeof getCommunityAccess>>) {
  if (!hasCommunityPermission(access.subject, "cms.discord.manage")) {
    throw forbidden();
  }
}

/** Load a connection that belongs to the community (any non-archived status). */
async function ensureConnection(connectionId: string) {
  const connection = await db.query.discordConnections.findFirst({
    where: and(
      eq(schema.discordConnections.id, connectionId),
      isNull(schema.discordConnections.archivedAt)
    )
  });
  if (!connection) {
    throw notFound("Discord server connection was not found");
  }
  return connection;
}

export async function registerDiscordRoutes(app: FastifyInstance) {
  // All connected servers + live status.
  app.get(
    "/v1/discord",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const rows = await db
        .select()
        .from(schema.discordConnections)
        .where(isNull(schema.discordConnections.archivedAt))
        .orderBy(schema.discordConnections.connectedAt);

      const connections = await Promise.all(
        rows.map(async (connection) => {
          let liveStatus = null;
          try {
            liveStatus = await fetchGuildStatus(connection.guildId);
          } catch (err) {
            request.log.warn({ err }, "discord status lookup failed");
          }
          // Keep the connection's own `status` enum; expose the live check separately.
          return { ...connection, liveStatus };
        })
      );

      return { appConfigured: discordConfigured, connections };
    }
  );

  // Build the bot-install OAuth URL (used for the first and every additional server).
  app.get(
    "/v1/discord/install-url",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      if (!discordConfigured) {
        throw blocked("The platform Discord app isn't configured yet.");
      }

      const url = new URL("https://discord.com/api/oauth2/authorize");
      url.searchParams.set("client_id", env.discordClientId);
      url.searchParams.set("scope", "bot applications.commands");
      url.searchParams.set("permissions", env.discordBotInvitePermissions);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("redirect_uri", env.discordInstallRedirectUri);
      url.searchParams.set("state", signInstallState());

      return { url: url.toString() };
    }
  );

  // Fixed OAuth redirect target. Creates a new connection per guild (or refreshes
  // an existing link to the same guild).
  app.get("/v1/discord/installed", async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, string | undefined>;
    const back = `${env.cmsAppUrl}/settings/connections/discord`;

    if (!query.state || !verifyInstallState(query.state)) {
      return reply.redirect(`${back}?discordError=invalid_state`);
    }

    if (query.error || !query.guild_id) {
      return reply.redirect(`${back}?discordError=${query.error ?? "no_guild"}`);
    }

    try {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const guildId = query.guild_id;
      const status = await fetchGuildStatus(guildId);
      if (!status.inGuild) {
        return reply.redirect(`${back}?discordError=bot_not_in_guild`);
      }

      const existing = await db.query.discordConnections.findFirst({
        where: eq(schema.discordConnections.guildId, guildId)
      });
      const now = new Date();
      const values = {
        guildId,
        guildName: status.guildName,
        installedByAccountId: context.account.id,
        status: (status.canManageRoles ? "connected" : "error") as "connected" | "error",
        botPermissionsOk: status.canManageRoles,
        lastError: status.canManageRoles ? null : "Bot is missing the Manage Roles permission",
        connectedAt: now,
        archivedAt: null,
        archivedByAccountId: null,
        updatedAt: now
      };

      if (existing) {
        await db
          .update(schema.discordConnections)
          .set(values)
          .where(eq(schema.discordConnections.id, existing.id));
      } else {
        await db.insert(schema.discordConnections).values(values);
      }

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "discord",
        action: "discord.connected",
        objectType: "discord_connection",
        objectId: guildId,
        metadata: { guildId, guildName: status.guildName, canManageRoles: status.canManageRoles }
      });

      return reply.redirect(back);
    } catch (err) {
      request.log.error({ err }, "discord install callback failed");
      return reply.redirect(`${back}?discordError=install_failed`);
    }
  });

  // Disconnect a specific server. The owner removes the bot in Discord.
  app.post(
    "/v1/discord/connections/:connectionId/disconnect",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const connection = await ensureConnection(request.params.connectionId);

      // Remove the connection entirely; its mappings, member state, and sync
      // events cascade away. The bot stays in the Discord server until the owner
      // removes it there; re-adding the server creates a fresh connection.
      await db
        .delete(schema.discordConnections)
        .where(eq(schema.discordConnections.id, connection.id));

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "discord",
        action: "discord.disconnected",
        objectType: "discord_connection",
        objectId: connection.guildId,
        metadata: { guildId: connection.guildId, guildName: connection.guildName }
      });

      return { ok: true };
    }
  );

  // Per-server settings: nickname sync + notification channels. Partial patch —
  // only the provided keys change.
  app.patch(
    "/v1/discord/connections/:connectionId/settings",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const connection = await ensureConnection(request.params.connectionId);

      const body = (request.body ?? {}) as {
        nicknameSync?: unknown;
        announcementChannelId?: unknown;
        logChannelId?: unknown;
        cadLogChannelId?: unknown;
        cadLogEvents?: unknown;
      };

      const settings = { ...(connection.settings ?? {}) };
      let provided = false;

      if (body.nicknameSync !== undefined) {
        if (typeof body.nicknameSync !== "boolean") {
          throw validationError("nicknameSync must be a boolean");
        }
        settings.nicknameSync = body.nicknameSync;
        provided = true;
      }

      for (const key of ["announcementChannelId", "logChannelId", "cadLogChannelId"] as const) {
        const value = body[key];
        if (value === undefined) {
          continue;
        }
        if (value !== null && (typeof value !== "string" || value.length > 32)) {
          throw validationError(`${key} must be a Discord channel id or null`);
        }
        settings[key] = value;
        provided = true;
      }

      if (body.cadLogEvents !== undefined) {
        if (
          !Array.isArray(body.cadLogEvents) ||
          !body.cadLogEvents.every(
            (event) =>
              typeof event === "string" &&
              (cadLogCategories as readonly string[]).includes(event)
          )
        ) {
          throw validationError(
            `cadLogEvents must be an array of: ${cadLogCategories.join(", ")}`
          );
        }
        settings.cadLogEvents = [...new Set(body.cadLogEvents as string[])];
        provided = true;
      }

      if (!provided) {
        throw validationError("At least one setting must be provided");
      }

      await db
        .update(schema.discordConnections)
        .set({ settings, updatedAt: new Date() })
        .where(eq(schema.discordConnections.id, connection.id));

      return { settings };
    }
  );

  // Postable text channels for a specific server (notification channel pickers).
  app.get(
    "/v1/discord/connections/:connectionId/channels",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const connection = await ensureConnection(request.params.connectionId);
      try {
        return { channels: await fetchGuildChannels(connection.guildId) };
      } catch {
        throw blocked("Couldn't reach Discord to load channels. Try again in a moment.");
      }
    }
  );

  // Assignable roles for a specific server (mapping picker).
  app.get(
    "/v1/discord/connections/:connectionId/roles",
    async (request: FastifyRequest<{ Params: ConnectionParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const connection = await ensureConnection(request.params.connectionId);
      try {
        return { roles: await fetchGuildRoles(connection.guildId) };
      } catch {
        throw blocked("Couldn't reach Discord to load roles. Try again in a moment.");
      }
    }
  );

  // What a full resync would change. Staff see this before they confirm one.
  app.post("/v1/discord/resync/preview", async (request) => {
    const access = await getCommunityAccess(await requireRequestContext(request));
    requireManageDiscord(access);
    return { servers: await previewCommunitySync() };
  });

  // Full resync across every connected server. Puts the previewed mappings into effect.
  app.post(
    "/v1/discord/resync",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const { mappingIds } = (request.body ?? {}) as { mappingIds?: unknown };
      if (!Array.isArray(mappingIds) || !mappingIds.every((id) => typeof id === "string")) {
        throw validationError("mappingIds must be the mappings from the preview");
      }

      await db.transaction(async (tx) => {
        const connections = await tx.select().from(schema.discordConnections).for("update");
        const mappings = await tx.select().from(schema.discordRoleMappings);
        for (const connection of connections) {
          const confirmed = new Set([...appliedMappingIds(connection), ...mappingIds]);
          const settings = {
            ...connection.settings,
            appliedMappingIds: mappings
              .filter((row) => row.connectionId === connection.id && confirmed.has(row.id))
              .map((row) => row.id)
          };
          await tx
            .update(schema.discordConnections)
            .set({ settings })
            .where(eq(schema.discordConnections.id, connection.id));
        }
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "discord",
          action: "discord.resynced",
          objectType: "community",
          objectId: null,
          metadata: { mappingIds }
        });
      });

      await startCommunitySync();
      return { ok: true };
    }
  );

  // Recent sync activity/errors.
  app.get(
    "/v1/discord/events",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const events = await db
        .select()
        .from(schema.discordSyncEvents)
        .orderBy(desc(schema.discordSyncEvents.createdAt))
        .limit(50);

      return { events };
    }
  );

  // --- Role mappings -------------------------------------------------------

  app.get(
    "/v1/discord/mappings",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const [mappings, connections, ranks, departments] = await Promise.all([
        db
          .select()
          .from(schema.discordRoleMappings),
        db
          .select()
          .from(schema.discordConnections),
        db
          .select({ id: schema.ranks.id, name: schema.ranks.name, departmentId: schema.ranks.departmentId })
          .from(schema.ranks),
        db
          .select({ id: schema.departments.id, name: schema.departments.name })
          .from(schema.departments)
      ]);

      const guildById = new Map(connections.map((c) => [c.id, c.guildName]));
      const applied = new Set(connections.flatMap(appliedMappingIds));
      const rankById = new Map(ranks.map((r) => [r.id, r]));
      const deptById = new Map(departments.map((d) => [d.id, d]));

      const enriched = mappings.map((mapping) => {
        const rank = mapping.subjectType === "rank" ? rankById.get(mapping.subjectId) : undefined;
        const dept = mapping.subjectType === "department" ? deptById.get(mapping.subjectId) : undefined;
        const baseName = rank?.name ?? dept?.name ?? "(removed)";
        const suffix =
          mapping.subjectType === "rank" && mapping.direction === "above"
            ? " & above"
            : mapping.subjectType === "rank" && mapping.direction === "below"
              ? " & below"
              : "";
        return {
          id: mapping.id,
          connectionId: mapping.connectionId,
          guildName: guildById.get(mapping.connectionId) ?? null,
          subjectType: mapping.subjectType,
          subjectId: mapping.subjectId,
          direction: mapping.direction,
          subjectName: baseName + suffix,
          subjectDepartmentId: rank?.departmentId ?? null,
          discordRoleId: mapping.discordRoleId,
          discordRoleName: mapping.discordRoleName,
          applied: applied.has(mapping.id)
        };
      });

      return { mappings: enriched };
    }
  );

  app.post(
    "/v1/discord/mappings",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      // Bulk: any number of targets (a rank — optionally and-above/below — or a
      // whole department) × any number of roles, all in the chosen server.
      const body = (request.body ?? {}) as {
        connectionId?: unknown;
        targets?: unknown;
        discordRoleIds?: unknown;
      };
      const connectionId = typeof body.connectionId === "string" ? body.connectionId : "";
      if (!connectionId) {
        throw validationError("connectionId is required");
      }
      if (!Array.isArray(body.targets) || body.targets.length === 0) {
        throw validationError("targets must be a non-empty array");
      }
      if (
        !Array.isArray(body.discordRoleIds) ||
        body.discordRoleIds.length === 0 ||
        !body.discordRoleIds.every((id) => typeof id === "string")
      ) {
        throw validationError("discordRoleIds must be a non-empty array of role ids");
      }
      const discordRoleIds = [...new Set(body.discordRoleIds as string[])];

      const targets = body.targets.map((raw, index) => {
        const t = (raw ?? {}) as { subjectType?: unknown; subjectId?: unknown; direction?: unknown };
        const subjectType =
          t.subjectType === "rank" || t.subjectType === "department"
            ? (t.subjectType as "rank" | "department")
            : null;
        const subjectId = typeof t.subjectId === "string" ? t.subjectId : "";
        const direction =
          subjectType === "rank" && (t.direction === "above" || t.direction === "below")
            ? t.direction
            : "exact";
        if (!subjectType || !subjectId) {
          throw validationError(`targets[${index}] needs a subjectType and subjectId`);
        }
        return { subjectType, subjectId, direction: direction as "exact" | "above" | "below" };
      });

      const connection = await ensureConnection(connectionId);

      // Every target subject must belong to the community.
      const rankIds = new Set(targets.filter((t) => t.subjectType === "rank").map((t) => t.subjectId));
      const deptIds = new Set(
        targets.filter((t) => t.subjectType === "department").map((t) => t.subjectId)
      );
      const [validRanks, validDepts] = await Promise.all([
        rankIds.size
          ? db
              .select({ id: schema.ranks.id })
              .from(schema.ranks)
              .where(isNull(schema.ranks.archivedAt))
          : Promise.resolve([] as { id: string }[]),
        deptIds.size
          ? db
              .select({ id: schema.departments.id })
              .from(schema.departments)
              .where(isNull(schema.departments.archivedAt))
          : Promise.resolve([] as { id: string }[])
      ]);
      const validRankIds = new Set(validRanks.map((r) => r.id));
      const validDeptIds = new Set(validDepts.map((d) => d.id));
      for (const t of targets) {
        if (t.subjectType === "rank" && !validRankIds.has(t.subjectId)) {
          throw notFound("A selected rank was not found");
        }
        if (t.subjectType === "department" && !validDeptIds.has(t.subjectId)) {
          throw notFound("A selected department was not found");
        }
      }

      // Every role must exist in the chosen server; snapshot names for display.
      const roleNameById = new Map<string, string>();
      try {
        const roles = await fetchGuildRoles(connection.guildId);
        const byId = new Map(roles.map((r) => [r.id, r.name]));
        for (const roleId of discordRoleIds) {
          const name = byId.get(roleId);
          if (name === undefined) {
            throw validationError("A selected role no longer exists in that Discord server.");
          }
          roleNameById.set(roleId, name);
        }
      } catch (err) {
        if (err && typeof err === "object" && "code" in err) throw err;
        throw blocked("Couldn't reach Discord to validate the roles. Try again in a moment.");
      }

      const now = new Date();
      const rows = targets.flatMap((t) =>
        discordRoleIds.map((discordRoleId) => ({
          connectionId,
          subjectType: t.subjectType,
          subjectId: t.subjectId,
          direction: t.direction,
          discordRoleId,
          discordRoleName: roleNameById.get(discordRoleId) ?? null
        }))
      );

      await db
        .insert(schema.discordRoleMappings)
        .values(rows)
        .onConflictDoUpdate({
          target: [
            schema.discordRoleMappings.connectionId,
            schema.discordRoleMappings.subjectType,
            schema.discordRoleMappings.subjectId,
            schema.discordRoleMappings.direction,
            schema.discordRoleMappings.discordRoleId
          ],
          set: { discordRoleName: sql`excluded.discord_role_name`, updatedAt: now }
        });

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "discord",
        action: "discord.mapping_changed",
        objectType: "discord_connection",
        objectId: connection.guildId,
        metadata: {
          change: "bulk_added",
          connectionId,
          targets,
          discordRoleIds,
          count: rows.length
        }
      });

      return { count: rows.length };
    }
  );

  app.delete(
    "/v1/discord/mappings/:mappingId",
    async (request: FastifyRequest<{ Params: MappingParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManageDiscord(access);

      const mapping = await db.query.discordRoleMappings.findFirst({
        where: eq(schema.discordRoleMappings.id, request.params.mappingId)
      });
      if (!mapping) {
        throw notFound("Mapping was not found");
      }

      await db
        .delete(schema.discordRoleMappings)
        .where(eq(schema.discordRoleMappings.id, mapping.id));

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "discord",
        action: "discord.mapping_changed",
        objectType: "discord_mapping",
        objectId: mapping.id,
        metadata: {
          change: "removed",
          connectionId: mapping.connectionId,
          subjectType: mapping.subjectType,
          subjectId: mapping.subjectId
        }
      });

      return { ok: true };
    }
  );

  // --- Per-member status (member profile) ----------------------------------

  app.get(
    "/v1/discord/members/:membershipId",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (
        !hasCommunityPermission(access.subject, "cms.members.read") &&
        !hasCommunityPermission(access.subject, "cms.members.manage") &&
        !hasCommunityPermission(access.subject, "cms.discord.manage")
      ) {
        throw forbidden();
      }

      const states = await db
        .select({
          state: schema.discordMemberState,
          guildName: schema.discordConnections.guildName
        })
        .from(schema.discordMemberState)
        .innerJoin(
          schema.discordConnections,
          eq(schema.discordMemberState.connectionId, schema.discordConnections.id)
        )
        .where(
          and(
            eq(schema.discordMemberState.membershipId, request.params.membershipId),
            isNull(schema.discordConnections.archivedAt)
          )
        );

      return { states: states.map((row) => ({ ...row.state, guildName: row.guildName })) };
    }
  );

  app.post(
    "/v1/discord/members/:membershipId/resync",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!hasCommunityPermission(access.subject, "cms.members.manage")) {
        throw forbidden();
      }

      triggerMemberSync(request.params.membershipId, request.log);
      return { ok: true };
    }
  );
}
