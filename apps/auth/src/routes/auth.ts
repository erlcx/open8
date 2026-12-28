import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { resolveAvatarImage } from "../lib/avatar";
import { env, robloxConfigured } from "../lib/env";
import { resolveSession } from "../lib/auth-session";
import {
  createLogin,
  getAuthUser,
  revokeToken,
  writeAuthAudit
} from "../lib/internal-api";
import {
  createPending,
  isValidChallenge,
  issueCode,
  redeemCode,
  takePending
} from "../lib/desktop-login";
import { clearCookie, createCookie, parseCookies, setCookies } from "../lib/cookies";
import { normalizeReturnTo, withResult } from "../lib/return-to";

const OAUTH_STATE_COOKIE = "open8_oauth_state";
const OAUTH_VERIFIER_COOKIE = "open8_oauth_verifier";
const OAUTH_RETURN_TO_COOKIE = "open8_oauth_return_to";
/** Marks an in-flight OAuth round-trip as a desktop (open8://) login; holds the pending id. */
const DESKTOP_LOGIN_COOKIE = "open8_desktop_login";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
/** How long someone has to come back from Roblox. */
const OAUTH_TTL_SECONDS = 600;
const ROBLOX_TIMEOUT_MS = 10_000;

interface RobloxProfile {
  id: string;
  name: string;
  image: string | null;
}

function callbackUrl() {
  return `${env.authUrl}/callback`;
}

/** Send the browser to Roblox. `/callback` finishes the login these cookies describe. */
function redirectToRoblox(
  reply: FastifyReply,
  flow: { returnTo: string } | { desktopLoginId: string }
) {
  const state = randomBytes(24).toString("hex");
  const verifier = randomBytes(32).toString("base64url");

  setCookies(reply, [
    createCookie(OAUTH_STATE_COOKIE, state, OAUTH_TTL_SECONDS),
    createCookie(OAUTH_VERIFIER_COOKIE, verifier, OAUTH_TTL_SECONDS),
    // Each kind of login clears the other's cookie, or an abandoned one would take over.
    "returnTo" in flow
      ? createCookie(OAUTH_RETURN_TO_COOKIE, flow.returnTo, OAUTH_TTL_SECONDS)
      : clearCookie(OAUTH_RETURN_TO_COOKIE),
    "desktopLoginId" in flow
      ? createCookie(DESKTOP_LOGIN_COOKIE, flow.desktopLoginId, OAUTH_TTL_SECONDS)
      : clearCookie(DESKTOP_LOGIN_COOKIE)
  ]);

  const url = new URL("https://apis.roblox.com/oauth/v1/authorize");
  url.searchParams.set("client_id", env.robloxClientId as string);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", callbackUrl());
  url.searchParams.set("scope", "openid profile");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
  url.searchParams.set("code_challenge_method", "S256");
  return reply.redirect(url.toString());
}

const clearOauthCookies = () =>
  [
    OAUTH_STATE_COOKIE,
    OAUTH_VERIFIER_COOKIE,
    OAUTH_RETURN_TO_COOKIE,
    DESKTOP_LOGIN_COOKIE
  ].map(clearCookie);

async function exchangeCodeForProfile(code: string, verifier: string): Promise<RobloxProfile> {
  const tokenResponse = await fetch("https://apis.roblox.com/oauth/v1/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: env.robloxClientId as string,
      client_secret: env.robloxClientSecret as string,
      redirect_uri: callbackUrl()
    }),
    signal: AbortSignal.timeout(ROBLOX_TIMEOUT_MS)
  });

  if (!tokenResponse.ok) {
    throw new Error(`Roblox token exchange failed with status ${tokenResponse.status}`);
  }

  const tokenPayload = (await tokenResponse.json()) as {
    access_token?: string;
  };

  if (!tokenPayload.access_token) {
    throw new Error("Roblox token exchange did not return an access token");
  }

  const profileResponse = await fetch("https://apis.roblox.com/oauth/v1/userinfo", {
    headers: {
      authorization: `Bearer ${tokenPayload.access_token}`
    },
    signal: AbortSignal.timeout(ROBLOX_TIMEOUT_MS)
  });

  if (!profileResponse.ok) {
    throw new Error(`Roblox userinfo failed with status ${profileResponse.status}`);
  }

  const profilePayload = (await profileResponse.json()) as Record<string, unknown>;
  const id = String(profilePayload.sub ?? profilePayload.id ?? "");
  const name = String(
    profilePayload.name ?? profilePayload.preferred_username ?? profilePayload.nickname ?? ""
  ).trim();
  const image =
    typeof profilePayload.picture === "string"
      ? profilePayload.picture
      : typeof profilePayload.image === "string"
        ? profilePayload.image
        : null;

  if (!id || !name) {
    throw new Error("Roblox userinfo did not return an id and name");
  }

  return {
    id,
    name,
    image
  };
}

async function loginProfile(profile: RobloxProfile, request: FastifyRequest) {
  const existing = await getAuthUser(profile.id);
  const avatar = await resolveAvatarImage(profile.image, existing, request.log);
  return createLogin({ id: profile.id, name: profile.name, ...avatar }, request);
}

function validateDevIdentity(id: string, username: string): string | null {
  if (!id || !username) return "id and username are required";
  if (id.length > 80 || username.length > 80) {
    return "id and username must be at most 80 characters";
  }
  return null;
}

export async function registerAuthRoutes(app: FastifyInstance) {
  app.get("/login", async (request, reply) => {
    const { callbackURL } = request.query as Record<string, string | undefined>;
    const returnTo = normalizeReturnTo(callbackURL);
    // A new site gets here before its owner has made the Roblox app. The sign-in page says how.
    if (!robloxConfigured) return reply.redirect(withResult(returnTo, "authError", "not_set_up"));

    return redirectToRoblox(reply, { returnTo });
  });

  app.get("/callback", async (request, reply) => {
    const query = request.query as Record<string, string | undefined>;
    const cookies = parseCookies(request.headers.cookie);
    const expectedState = cookies.get(OAUTH_STATE_COOKIE);
    const verifier = cookies.get(OAUTH_VERIFIER_COOKIE);
    const returnTo = normalizeReturnTo(cookies.get(OAUTH_RETURN_TO_COOKIE));
    const desktopLoginId = cookies.get(DESKTOP_LOGIN_COOKIE);
    const fail = (reason: string) => {
      setCookies(reply, clearOauthCookies());
      return reply.redirect(
        desktopLoginId
          ? withResult(env.desktopAuthCallbackUrl, "error", reason)
          : withResult(returnTo, "authError", reason)
      );
    };

    if (!query.code || !verifier || !expectedState || query.state !== expectedState) {
      return fail("invalid_state");
    }

    try {
      const profile = await exchangeCodeForProfile(query.code, verifier);

      // Desktop (open8://) branch: this OAuth round-trip was started by the shell. Mint a
      // one-time exchange code bound to the PKCE challenge and deep-link the browser back
      // — do NOT hand the browser the session cookie; the session belongs to the desktop
      // app, redeemed via /desktop/login/redeem. Reuses the same session machinery.
      if (desktopLoginId) {
        const pendingLogin = takePending(desktopLoginId);
        if (!pendingLogin) {
          return fail("expired");
        }
        const { account, session } = await loginProfile(profile, request);
        const exchangeCode = issueCode({
          challenge: pendingLogin.challenge,
          sessionToken: session.token,
          accountId: account.id
        });
        await writeAuthAudit({
          actorAccountId: account.id,
          area: "auth",
          action: "auth.desktop_login_issued",
          objectType: "session",
          objectId: session.id,
          metadata: { via: "desktop" }
        });
        setCookies(reply, clearOauthCookies());
        return reply.redirect(withResult(env.desktopAuthCallbackUrl, "code", exchangeCode));
      }

      const { session } = await loginProfile(profile, request);
      setCookies(reply, [
        ...clearOauthCookies(),
        createCookie(env.sessionCookieName, session.token, SESSION_TTL_SECONDS)
      ]);
      return reply.redirect(returnTo);
    } catch (error) {
      request.log.error(error);
      return fail("oauth_failed");
    }
  });

  // Dev-only fake login: mint a session for an arbitrary id/username so the rest
  // of the product can be exercised without Roblox OAuth. Mirrors `/callback`
  // (upsert user → ensure account → create session → set cookie → redirect) but
  // with a caller-supplied profile. Gated by `AUTH_DEV_LOGIN` and never in prod.
  app.get("/dev/login", async (request, reply) => {
    if (!env.devLoginEnabled) {
      // Don't advertise the route when it's off.
      return reply.callNotFound();
    }

    const query = request.query as Record<string, string | undefined>;
    const id = (query.id ?? "").trim();
    const username = (query.username ?? "").trim();
    const returnTo = normalizeReturnTo(query.callbackURL);

    const validationError = validateDevIdentity(id, username);
    if (validationError) return reply.status(400).send({ error: validationError });

    const { session } = await loginProfile({ id, name: username, image: null }, request);

    setCookies(reply, [
      createCookie(env.sessionCookieName, session.token, SESSION_TTL_SECONDS)
    ]);

    return reply.redirect(returnTo);
  });

  // --- Desktop (open8://) login ------------------------------------------
  // The Open8 shell opens this in the system browser with a PKCE code challenge. We
  // store a short-TTL pending login and run the SAME Roblox OAuth flow; `/callback`
  // detects the desktop cookie and finishes by deep-linking back with an exchange code.
  app.get("/desktop/login/initiate", async (request, reply) => {
    if (!robloxConfigured) {
      return reply.status(503).send({ error: "Roblox OAuth is not configured" });
    }

    const query = request.query as Record<string, string | undefined>;
    if (query.method !== "S256" || !isValidChallenge(query.challenge)) {
      return reply.status(400).send({ error: "A valid S256 code challenge is required" });
    }

    return redirectToRoblox(reply, { desktopLoginId: createPending(query.challenge) });
  });

  // The shell redeems the one-time code + verifier here and receives the session token
  // to inject into its own session partition. Single-use, short-TTL, verifier-bound.
  app.post("/desktop/login/redeem", async (request, reply) => {
    const body =
      typeof request.body === "object" && request.body
        ? (request.body as Record<string, unknown>)
        : {};
    const result = redeemCode(body.code, body.verifier);
    if (!result.ok) {
      return reply.status(400).send({ error: result.error });
    }

    await writeAuthAudit({
      actorAccountId: result.accountId,
      area: "auth",
      action: "auth.desktop_login_redeemed",
      objectType: "session",
      objectId: null,
      metadata: { via: "desktop" }
    });

    return reply.send({
      token: result.sessionToken,
      expiresInSeconds: SESSION_TTL_SECONDS
    });
  });

  // Dev-only desktop login. Unlike the browser route above, this returns the
  // token for Electron to inject into its isolated persistent session partition.
  app.post("/desktop/login/dev", async (request, reply) => {
    if (!env.devLoginEnabled) return reply.callNotFound();

    const body =
      typeof request.body === "object" && request.body
        ? (request.body as Record<string, unknown>)
        : {};
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const validationError = validateDevIdentity(id, username);
    if (validationError) return reply.status(400).send({ error: validationError });

    const { session } = await loginProfile({ id, name: username, image: null }, request);

    return reply.send({
      token: session.token,
      expiresInSeconds: SESSION_TTL_SECONDS
    });
  });

  app.post("/logout", async (request, reply) => {
    const token = parseCookies(request.headers.cookie).get(env.sessionCookieName);

    if (token) {
      await revokeToken(token);
    }

    setCookies(reply, [clearCookie(env.sessionCookieName)]);
    return reply.status(204).send();
  });

  app.get("/session", async (request, reply) => {
    const resolved = await resolveSession(request);
    if (!resolved) {
      return reply.status(401).send({
        error: "Unauthorized"
      });
    }

    return reply.send({
      user: {
        id: resolved.user.id,
        name: resolved.user.name,
        email: null,
        image: resolved.user.image
      },
      session: {
        id: resolved.session.id,
        userId: resolved.session.userId,
        expiresAt: new Date(resolved.session.expiresAt).toISOString()
      },
      account: resolved.account
    });
  });
}
