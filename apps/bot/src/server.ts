import "./lib/load-env";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { isInternalSecret } from "@open8/service-config";
import { closeOnSignal } from "@open8/service-config/server";

import { discordConfigured, env } from "./lib/env";
import { gatewayReport, startGateway, stopGateway } from "./discord/gateway";
import {
  botCanManageRoles,
  createChannelMessage,
  DiscordNotConfiguredError,
  getGuild,
  getGuildChannels,
  getGuildRoles,
  isDiscordStatus,
  openDirectMessage,
  type OutboundMessagePayload
} from "./discord/rest";
import {
  previewCommunity,
  reconcileAccount,
  reconcileMember,
  startCommunitySync
} from "./sync/reconcile";

const app = Fastify({ logger: true });

await app.register(cors, {
  origin: env.corsOrigins,
  credentials: true
});

app.get("/health", async () => ({
  ok: true,
  service: "open8-bot",
  discord: discordConfigured ? "configured" : "unconfigured"
}));

interface MemberSyncBody {
  membershipId?: unknown;
}
interface AccountSyncBody {
  accountId?: unknown;
  /** The Discord account it was linked to until now, which gives up its roles. */
  unlinkedDiscordUserId?: unknown;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new BadRequest(`${field} is required`);
  }
  return value;
}

class BadRequest extends Error {}

app.setErrorHandler((error, _request, reply) => {
  if (error instanceof BadRequest) {
    return reply.status(400).send({ error: { code: "validation_error", message: error.message } });
  }
  if (error instanceof DiscordNotConfiguredError) {
    return reply.status(503).send({ error: { code: "discord_unconfigured", message: error.message } });
  }
  app.log.error(error);
  return reply.status(500).send({ error: { code: "internal_error", message: "Unexpected server error" } });
});

// Server-to-server only. The hook covers everything registered here, however its URL is spelled.
await app.register(async (internal) => {
  internal.addHook("preHandler", async (request, reply) => {
    if (!isInternalSecret(request.headers["x-internal-secret"])) {
      return reply
        .status(401)
        .send({ error: { code: "unauthorized", message: "Invalid internal secret" } });
    }
  });

  /** Reconcile one member's roles. */
  internal.post("/internal/sync/member", async (request) => {
    const body = (request.body ?? {}) as MemberSyncBody;
    const membershipId = requireString(body.membershipId, "membershipId");
    const result = await reconcileMember(membershipId);
    return { result };
  });

  /** Start reconciling every linked member. It can take minutes, so nobody waits for it. */
  internal.post("/internal/sync/community", async (_request, reply) => {
    if (!discordConfigured) throw new DiscordNotConfiguredError();
    startCommunitySync(app.log);
    return reply.status(202).send({ ok: true });
  });

  /** What that would change, without changing it. */
  internal.post("/internal/sync/community/preview", async () => {
    if (!discordConfigured) throw new DiscordNotConfiguredError();
    return { servers: await previewCommunity() };
  });

  /** Reconcile the member behind an account (after link/unlink). */
  internal.post("/internal/sync/account", async (request) => {
    const body = (request.body ?? {}) as AccountSyncBody;
    const accountId = requireString(body.accountId, "accountId");
    const unlinked = body.unlinkedDiscordUserId;
    const results = await reconcileAccount(accountId, typeof unlinked === "string" ? unlinked : null);
    return { count: results.length, results };
  });

  /** List the guild's assignable roles for the CMS mapping pickers. */
  internal.get("/internal/guild/:guildId/roles", async (request) => {
    const { guildId } = request.params as { guildId: string };
    const roles = await getGuildRoles(guildId);
    // Drop @everyone (its id equals the guild id) and bot/integration-managed roles,
    // which can't be assigned to members; present highest-first.
    const assignable = roles
      .filter((role) => role.id !== guildId && !role.managed)
      .sort((a, b) => b.position - a.position)
      .map((role) => ({ id: role.id, name: role.name, color: role.color, position: role.position }));
    return { roles: assignable };
  });

  /**
   * Relay a fully composed message (embeds, role mentions, buttons) into a channel, or
   * to one person. The API builds the payload; the bot only talks to Discord.
   */
  internal.post("/internal/message", async (request) => {
    const body = (request.body ?? {}) as OutboundMessagePayload & {
      channelId?: unknown;
      userId?: unknown;
    };
    const channelId = body.userId
      ? await openDirectMessage(requireString(body.userId, "userId"))
      : requireString(body.channelId, "channelId");
    await createChannelMessage(channelId, body);
    return { ok: true };
  });

  /** List the guild's postable text channels for the CMS notification pickers. */
  internal.get("/internal/guild/:guildId/channels", async (request) => {
    const { guildId } = request.params as { guildId: string };
    const channels = await getGuildChannels(guildId);
    const categoryNames = new Map(
      channels.filter((channel) => channel.type === 4).map((channel) => [channel.id, channel.name])
    );
    // Text (0) and announcement (5) channels are the ones the bot can post to.
    const postable = channels
      .filter((channel) => channel.type === 0 || channel.type === 5)
      .sort((a, b) => a.position - b.position)
      .map((channel) => ({
        id: channel.id,
        name: channel.name,
        parentName: channel.parent_id ? categoryNames.get(channel.parent_id) ?? null : null,
        position: channel.position
      }));
    return { channels: postable };
  });

  /** Whether the bot is in the guild and can manage roles there. */
  internal.get("/internal/guild/:guildId/status", async (request) => {
    const { guildId } = request.params as { guildId: string };
    if (!discordConfigured) {
      return { inGuild: false, guildName: null, canManageRoles: false, configured: false };
    }
    try {
      const [guild, canManageRoles] = await Promise.all([getGuild(guildId), botCanManageRoles(guildId)]);
      return { inGuild: true, guildName: guild.name, canManageRoles, configured: true };
    } catch (err) {
      if (isDiscordStatus(err, 403) || isDiscordStatus(err, 404)) {
        return { inGuild: false, guildName: null, canManageRoles: false, configured: true };
      }
      throw err;
    }
  });

  /** For the CMS status page, asked for by the API. */
  internal.get("/internal/status", async () => gatewayReport());
});

// Not awaited: the API can ask what's wrong while the bot can't connect.
void startGateway({
  info: (msg) => app.log.info(msg),
  error: (err, msg) => app.log.error({ err }, msg)
});

app.listen({
  host: "0.0.0.0",
  port: env.port
});

closeOnSignal(() => Promise.all([app.close(), stopGateway()]));
