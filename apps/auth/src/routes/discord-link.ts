import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";

import { discordLinkConfigured, env } from "../lib/env";
import { clearCookie, createCookie, parseCookies, setCookies } from "../lib/cookies";
import { resolveSession } from "../lib/auth-session";
import { DiscordAlreadyLinkedError, updateDiscordLink } from "../lib/internal-api";
import { normalizeReturnTo, withResult } from "../lib/return-to";

const STATE_COOKIE = "open8_discord_link_state";
const RETURN_TO_COOKIE = "open8_discord_link_return";
const LINK_TTL_SECONDS = 600;
const DISCORD_TIMEOUT_MS = 10_000;

interface DiscordProfile {
  id: string;
  username: string;
}

async function exchangeCodeForProfile(code: string): Promise<DiscordProfile> {
  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: env.discordClientId as string,
      client_secret: env.discordClientSecret as string,
      redirect_uri: env.discordLinkRedirectUri
    }),
    signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS)
  });

  if (!tokenResponse.ok) {
    throw new Error(`Discord token exchange failed with status ${tokenResponse.status}`);
  }

  const tokenPayload = (await tokenResponse.json()) as { access_token?: string };
  if (!tokenPayload.access_token) {
    throw new Error("Discord token exchange did not return an access token");
  }

  const profileResponse = await fetch("https://discord.com/api/users/@me", {
    headers: { authorization: `Bearer ${tokenPayload.access_token}` },
    signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS)
  });
  if (!profileResponse.ok) {
    throw new Error(`Discord userinfo failed with status ${profileResponse.status}`);
  }

  const payload = (await profileResponse.json()) as {
    id?: string;
    username?: string;
    global_name?: string | null;
  };
  if (!payload.id) {
    throw new Error("Discord userinfo did not return an id");
  }

  return { id: payload.id, username: payload.global_name || payload.username || payload.id };
}

/**
 * Best-effort reconcile of the account's Discord roles, and removal of the synced ones
 * from the Discord account it was linked to before.
 */
function triggerAccountSync(
  accountId: string,
  unlinkedDiscordUserId: string | null,
  log: FastifyRequest["log"]
) {
  fetch(`${env.botServiceUrl}/internal/sync/account`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-secret": env.internalSecret
    },
    body: JSON.stringify({ accountId, unlinkedDiscordUserId }),
    signal: AbortSignal.timeout(30_000)
  }).catch((err) => log.warn({ err }, "discord account sync dispatch failed"));
}

export async function registerDiscordLinkRoutes(app: FastifyInstance) {
  // Start the link flow: redirect the signed-in member to Discord's consent screen.
  app.get("/link/discord", async (request, reply) => {
    if (!discordLinkConfigured) {
      return reply.status(503).send({ error: "Discord linking is not configured" });
    }

    const resolved = await resolveSession(request);
    if (!resolved) {
      return reply.status(401).send({ error: "Unauthorized" });
    }

    const query = request.query as Record<string, string | undefined>;
    const state = randomBytes(24).toString("hex");

    setCookies(reply, [
      createCookie(STATE_COOKIE, state, LINK_TTL_SECONDS),
      createCookie(RETURN_TO_COOKIE, normalizeReturnTo(query.returnTo), LINK_TTL_SECONDS)
    ]);

    const authorizeUrl = new URL("https://discord.com/api/oauth2/authorize");
    authorizeUrl.searchParams.set("client_id", env.discordClientId as string);
    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set("redirect_uri", env.discordLinkRedirectUri);
    authorizeUrl.searchParams.set("scope", "identify");
    authorizeUrl.searchParams.set("state", state);

    return reply.redirect(authorizeUrl.toString());
  });

  // Discord redirects here after consent: store the Discord identity on the account.
  app.get("/link/discord/callback", async (request, reply) => {
    const query = request.query as Record<string, string | undefined>;
    const cookies = parseCookies(request.headers.cookie);
    const expectedState = cookies.get(STATE_COOKIE);
    const returnTo = normalizeReturnTo(cookies.get(RETURN_TO_COOKIE));

    setCookies(reply, [clearCookie(STATE_COOKIE), clearCookie(RETURN_TO_COOKIE)]);

    if (!query.code || !query.state || !expectedState || query.state !== expectedState) {
      return reply.redirect(withResult(returnTo, "discordError", "invalid_state"));
    }

    try {
      const resolved = await resolveSession(request);
      if (!resolved) {
        return reply.redirect(withResult(returnTo, "discordError", "unauthorized"));
      }

      const profile = await exchangeCodeForProfile(query.code);
      const linked = await updateDiscordLink(resolved.token, {
        discordUserId: profile.id,
        discordUsername: profile.username
      });
      if (!linked.accountId) throw new Error("Session expired while linking Discord");
      triggerAccountSync(linked.accountId, linked.unlinkedDiscordUserId, request.log);

      return reply.redirect(withResult(returnTo, "discordLinked", "1"));
    } catch (error) {
      if (error instanceof DiscordAlreadyLinkedError) {
        return reply.redirect(withResult(returnTo, "discordError", "already_linked"));
      }
      request.log.error(error);
      return reply.redirect(withResult(returnTo, "discordError", "link_failed"));
    }
  });

  // Unlink: clear the Discord identity and strip synced roles everywhere.
  app.post("/link/discord/disconnect", async (request, reply) => {
    const resolved = await resolveSession(request);
    if (!resolved) return reply.status(401).send({ error: "Unauthorized" });
    const unlinked = await updateDiscordLink(resolved.token, { disconnect: true });
    if (!unlinked.accountId) return reply.status(401).send({ error: "Unauthorized" });
    triggerAccountSync(unlinked.accountId, unlinked.unlinkedDiscordUserId, request.log);

    return reply.status(204).send();
  });
}
