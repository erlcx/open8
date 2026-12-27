import { internalSecret, publicUrl, serviceUrl, siteOrigins } from "@openten8/service-config";

export const env = {
  port: Number(process.env.PORT ?? 4001),
  /** This service's own public address; Roblox and Discord redirect back to it. */
  authUrl: publicUrl("auth"),
  apiServiceUrl: serviceUrl("API_SERVICE_URL"),
  /** CDN service, used to cache the Roblox avatar into our bucket on sign-in. */
  cdnServiceUrl: serviceUrl("CDN_SERVICE_URL"),
  /** Bot service, used to reconcile roles right after a link/unlink. */
  botServiceUrl: serviceUrl("BOT_SERVICE_URL"),
  /** Proves to the other services that a call comes from one of us. */
  internalSecret,
  corsOrigins: siteOrigins,
  /** Default redirect target after a successful login to the CMS frontend. */
  cmsAppUrl: publicUrl("cms"),
  /** Roblox OAuth2 app credentials. Required for Roblox sign-in to work. */
  robloxClientId: process.env.ROBLOX_CLIENT_ID,
  robloxClientSecret: process.env.ROBLOX_CLIENT_SECRET,
  /** Shared platform Discord application — used for per-user account linking (`identify`). */
  discordClientId: process.env.DISCORD_CLIENT_ID,
  discordClientSecret: process.env.DISCORD_CLIENT_SECRET,
  /** Where Discord redirects after a member links their account (this service's callback). */
  discordLinkRedirectUri: `${publicUrl("auth")}/link/discord/callback`,
  sessionCookieName: "openten8_session",
  /**
   * Where the browser is deep-linked back to after a desktop (openten8://) login, with the
   * one-time exchange code. The OpenTen8 shell registers this custom protocol.
   */
  desktopAuthCallbackUrl: "openten8://auth/callback",
  /**
   * Dev-only fake login (`GET /dev/login`). Opt-in via `AUTH_DEV_LOGIN=true` and
   * never honored in production — it mints a session for an arbitrary
   * id/username and must never be reachable in a real deployment.
   */
  devLoginEnabled:
    process.env.NODE_ENV !== "production" && process.env.AUTH_DEV_LOGIN === "true"
};

export const robloxConfigured = Boolean(env.robloxClientId && env.robloxClientSecret);
export const discordLinkConfigured = Boolean(env.discordClientId && env.discordClientSecret);
