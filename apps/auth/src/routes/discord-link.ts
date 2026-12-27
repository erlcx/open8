import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { discordLinkConfigured, env } from "../lib/env";
import {
  clearCookie,
  isSecureRequest,
  parseCookies,
  serializeCookie,
  setCookies
} from "../lib/cookies";
import { resolveSession } from "../lib/auth-session";
import { updateDiscordLink } from "../lib/internal-api";

const STATE_COOKIE = "openten8_discord_link_state";
const RETURN_TO_COOKIE = "openten8_discord_link_return";

interface DiscordProfile {
  id: string;
  username: string;
}

function normalizeReturnTo(value?: string) {
  if (!value) {
    return env.cmsAppUrl;
  }
  try {
    const url = new URL(value);
    return env.corsOrigins.includes(url.origin) ? url.toString() : env.cmsAppUrl;
  } catch {
    return env.cmsAppUrl;
  }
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
    })
  });

  if (!tokenResponse.ok) {
    throw new Error(`Discord token exchange failed with status ${tokenResponse.status}`);
  }

  const tokenPayload = (await tokenResponse.json()) as { access_token?: string };
  if (!tokenPayload.access_token) {
    throw new Error("Discord token exchange did not return an access token");
  }

  const profileResponse = await fetch("https://discord.com/api/users/@me", {
    headers: { authorization: `Bearer ${tokenPayload.access_token}` }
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

/** Best-effort reconcile of the account's Discord roles. */
async function triggerAccountSync(accountId: string, log: FastifyRequest["log"]) {
  fetch(`${env.botServiceUrl}/internal/sync/account`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-secret": env.internalSecret
    },
    body: JSON.stringify({ accountId })
  }).catch((err) => log.warn({ err }, "discord account sync dispatch failed"));
}

async function accountForRequest(request: FastifyRequest, reply: FastifyReply) {
  const resolved = await resolveSession(request);
  if (!resolved) {
    reply.status(401).send({ error: "Unauthorized" });
    return null;
  }
  return resolved;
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

    const secure = isSecureRequest(request);
    const returnTo = normalizeReturnTo(
      typeof request.query === "object" && request.query
        ? (request.query as Record<string, string | undefined>).returnTo
        : undefined
    );
    const state = randomBytes(24).toString("hex");

    setCookies(reply, [
      serializeCookie(STATE_COOKIE, state, {
        path: "/",
        httpOnly: true,
        secure,
        sameSite: "Lax",
        maxAge: 600
      }),
      serializeCookie(RETURN_TO_COOKIE, returnTo, {
        path: "/",
        httpOnly: true,
        secure,
        sameSite: "Lax",
        maxAge: 600
      })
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
    const secure = isSecureRequest(request);
    const query =
      typeof request.query === "object" && request.query
        ? (request.query as Record<string, string | undefined>)
        : {};
    const cookies = parseCookies(request.headers.cookie);
    const expectedState = cookies.get(STATE_COOKIE);
    const returnTo = normalizeReturnTo(cookies.get(RETURN_TO_COOKIE));

    const clearStateCookies = [clearCookie(STATE_COOKIE, secure), clearCookie(RETURN_TO_COOKIE, secure)];

    if (!query.code || !query.state || !expectedState || query.state !== expectedState) {
      setCookies(reply, clearStateCookies);
      return reply.redirect(`${returnTo}?discordError=invalid_state`);
    }

    const resolved = await resolveSession(request);
    if (!resolved) {
      setCookies(reply, clearStateCookies);
      return reply.redirect(`${returnTo}?discordError=unauthorized`);
    }

    try {
      const profile = await exchangeCodeForProfile(query.code);
      const linked = await updateDiscordLink(resolved.session.token, {
        discordUserId: profile.id,
        discordUsername: profile.username
      });
      if (!linked.accountId) throw new Error("Session expired while linking Discord");
      triggerAccountSync(linked.accountId, request.log);

      setCookies(reply, clearStateCookies);
      return reply.redirect(`${returnTo}?discordLinked=1`);
    } catch (error) {
      request.log.error(error);
      setCookies(reply, clearStateCookies);
      return reply.redirect(`${returnTo}?discordError=link_failed`);
    }
  });

  // Unlink: clear the Discord identity and strip synced roles everywhere.
  app.post("/link/discord/disconnect", async (request, reply) => {
    const resolved = await accountForRequest(request, reply);
    if (!resolved) {
      return;
    }
    const unlinked = await updateDiscordLink(resolved.session.token, { disconnect: true });
    if (!unlinked.accountId) return reply.status(401).send({ error: "Unauthorized" });
    triggerAccountSync(unlinked.accountId, request.log);

    return reply.status(204).send();
  });
}
