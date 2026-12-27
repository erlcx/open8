import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";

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
import {
  clearCookie,
  isSecureRequest,
  parseCookies,
  serializeCookie,
  setCookies
} from "../lib/cookies";

const OAUTH_STATE_COOKIE = "openten8_oauth_state";
const OAUTH_RETURN_TO_COOKIE = "openten8_oauth_return_to";
/** Marks an in-flight OAuth round-trip as a desktop (openten8://) login; holds the pending id. */
const DESKTOP_LOGIN_COOKIE = "openten8_desktop_login";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

interface RobloxProfile {
  id: string;
  name: string;
  image: string | null;
}

function callbackUrl() {
  return `${env.authUrl}/callback`;
}

function normalizeCallbackUrl(value?: string) {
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

async function exchangeCodeForProfile(code: string): Promise<RobloxProfile> {
  const tokenResponse = await fetch("https://apis.roblox.com/oauth/v1/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: env.robloxClientId as string,
      client_secret: env.robloxClientSecret as string,
      redirect_uri: callbackUrl()
    })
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
    }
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
    if (!robloxConfigured) {
      return reply.status(503).send({
        error: "Roblox OAuth is not configured"
      });
    }

    const secure = isSecureRequest(request);
    const callbackURL = normalizeCallbackUrl(
      typeof request.query === "object" && request.query
        ? (request.query as Record<string, string | undefined>).callbackURL
        : undefined
    );
    const state = randomBytes(24).toString("hex");

    setCookies(reply, [
      serializeCookie(OAUTH_STATE_COOKIE, state, {
        path: "/",
        httpOnly: true,
        secure,
        sameSite: "Lax",
        maxAge: 600
      }),
      serializeCookie(OAUTH_RETURN_TO_COOKIE, callbackURL, {
        path: "/",
        httpOnly: true,
        secure,
        sameSite: "Lax",
        maxAge: 600
      })
    ]);

    const authorizationUrl = new URL("https://apis.roblox.com/oauth/v1/authorize");
    authorizationUrl.searchParams.set("client_id", env.robloxClientId as string);
    authorizationUrl.searchParams.set("response_type", "code");
    authorizationUrl.searchParams.set("redirect_uri", callbackUrl());
    authorizationUrl.searchParams.set("scope", "openid profile");
    authorizationUrl.searchParams.set("state", state);

    return reply.redirect(authorizationUrl.toString());
  });

  app.get("/callback", async (request, reply) => {
    const secure = isSecureRequest(request);
    const query =
      typeof request.query === "object" && request.query
        ? (request.query as Record<string, string | undefined>)
        : {};
    const cookies = parseCookies(request.headers.cookie);
    const expectedState = cookies.get(OAUTH_STATE_COOKIE);
    const returnTo = normalizeCallbackUrl(cookies.get(OAUTH_RETURN_TO_COOKIE));
    const desktopLoginId = cookies.get(DESKTOP_LOGIN_COOKIE);

    if (!query.code || !query.state || !expectedState || query.state !== expectedState) {
      setCookies(reply, [
        clearCookie(OAUTH_STATE_COOKIE, secure),
        clearCookie(OAUTH_RETURN_TO_COOKIE, secure)
      ]);
      return reply.redirect(`${returnTo}?authError=invalid_state`);
    }

    try {
      const profile = await exchangeCodeForProfile(query.code);

      const { account, session } = await loginProfile(profile, request);

      // Desktop (openten8://) branch: this OAuth round-trip was started by the shell. Mint a
      // one-time exchange code bound to the PKCE challenge and deep-link the browser back
      // — do NOT hand the browser the session cookie; the session belongs to the desktop
      // app, redeemed via /desktop/login/redeem. Reuses the same session machinery.
      if (desktopLoginId) {
        const clearDesktop = [
          clearCookie(OAUTH_STATE_COOKIE, secure),
          clearCookie(OAUTH_RETURN_TO_COOKIE, secure),
          clearCookie(DESKTOP_LOGIN_COOKIE, secure)
        ];
        const pendingLogin = takePending(desktopLoginId);
        if (!pendingLogin) {
          setCookies(reply, clearDesktop);
          return reply.redirect(`${env.desktopAuthCallbackUrl}?error=expired`);
        }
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
        setCookies(reply, clearDesktop);
        const callback = new URL(env.desktopAuthCallbackUrl);
        callback.searchParams.set("code", exchangeCode);
        return reply.redirect(callback.toString());
      }

      setCookies(reply, [
        clearCookie(OAUTH_STATE_COOKIE, secure),
        clearCookie(OAUTH_RETURN_TO_COOKIE, secure),
        serializeCookie(env.sessionCookieName, session.token, {
          path: "/",
          httpOnly: true,
          secure,
          sameSite: "Lax",
          maxAge: SESSION_TTL_MS / 1000
        })
      ]);

      return reply.redirect(returnTo);
    } catch (error) {
      request.log.error(error);
      setCookies(reply, [
        clearCookie(OAUTH_STATE_COOKIE, secure),
        clearCookie(OAUTH_RETURN_TO_COOKIE, secure)
      ]);
      return reply.redirect(`${returnTo}?authError=oauth_failed`);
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

    const secure = isSecureRequest(request);
    const query =
      typeof request.query === "object" && request.query
        ? (request.query as Record<string, string | undefined>)
        : {};

    const id = (query.id ?? "").trim();
    const username = (query.username ?? "").trim();
    const returnTo = normalizeCallbackUrl(query.callbackURL);

    const validationError = validateDevIdentity(id, username);
    if (validationError) return reply.status(400).send({ error: validationError });

    const { session } = await loginProfile({ id, name: username, image: null }, request);

    setCookies(reply, [
      serializeCookie(env.sessionCookieName, session.token, {
        path: "/",
        httpOnly: true,
        secure,
        sameSite: "Lax",
        maxAge: SESSION_TTL_MS / 1000
      })
    ]);

    return reply.redirect(returnTo);
  });

  // --- Desktop (openten8://) login ------------------------------------------
  // The OpenTen8 shell opens this in the system browser with a PKCE code challenge. We
  // store a short-TTL pending login and run the SAME Roblox OAuth flow; `/callback`
  // detects the desktop cookie and finishes by deep-linking back with an exchange code.
  app.get("/desktop/login/initiate", async (request, reply) => {
    if (!robloxConfigured) {
      return reply.status(503).send({ error: "Roblox OAuth is not configured" });
    }

    const query =
      typeof request.query === "object" && request.query
        ? (request.query as Record<string, string | undefined>)
        : {};
    if (query.method !== "S256" || !isValidChallenge(query.challenge)) {
      return reply.status(400).send({ error: "A valid S256 code challenge is required" });
    }

    const secure = isSecureRequest(request);
    const state = randomBytes(24).toString("hex");
    const pendingId = createPending(query.challenge);

    setCookies(reply, [
      serializeCookie(OAUTH_STATE_COOKIE, state, {
        path: "/",
        httpOnly: true,
        secure,
        sameSite: "Lax",
        maxAge: 600
      }),
      serializeCookie(DESKTOP_LOGIN_COOKIE, pendingId, {
        path: "/",
        httpOnly: true,
        secure,
        sameSite: "Lax",
        maxAge: 600
      })
    ]);

    const authorizationUrl = new URL("https://apis.roblox.com/oauth/v1/authorize");
    authorizationUrl.searchParams.set("client_id", env.robloxClientId as string);
    authorizationUrl.searchParams.set("response_type", "code");
    authorizationUrl.searchParams.set("redirect_uri", callbackUrl());
    authorizationUrl.searchParams.set("scope", "openid profile");
    authorizationUrl.searchParams.set("state", state);

    return reply.redirect(authorizationUrl.toString());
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
      expiresInSeconds: SESSION_TTL_MS / 1000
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
      expiresInSeconds: SESSION_TTL_MS / 1000
    });
  });

  app.post("/logout", async (request, reply) => {
    const secure = isSecureRequest(request);
    const token = parseCookies(request.headers.cookie).get(env.sessionCookieName);

    if (token) {
      await revokeToken(token);
    }

    setCookies(reply, [clearCookie(env.sessionCookieName, secure)]);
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
