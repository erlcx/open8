import {
  internalSecret,
  publicUrl,
  secretFor,
  serviceUrl,
  siteOrigins
} from "@openten8/service-config";

function required(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

const production = process.env.NODE_ENV === "production";

export const env = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  authServiceUrl: serviceUrl("AUTH_SERVICE_URL"),
  /** CDN service, used server-to-server to seed the platform default-asset registry
   * from the system-asset manifest (`GET /v1/system/assets`). */
  cdnServiceUrl: serviceUrl("CDN_SERVICE_URL"),
  /** Bot service used to verify Discord guilds, read roles, and trigger role syncs. */
  botServiceUrl: serviceUrl("BOT_SERVICE_URL"),
  /** Game integration service: verifies/encrypts server keys and serves live state. */
  integrationsServiceUrl: serviceUrl("INTEGRATIONS_SERVICE_URL"),
  /** Proves to the other services that a call comes from one of us. */
  internalSecret,
  corsOrigins: siteOrigins,
  /** The Roblox user ID allowed to set up the community and become its owner. */
  ownerRobloxId: process.env.OWNER_ROBLOX_ID?.trim() ?? "",
  /** CMS frontend base, used to redirect back after the Discord install callback. */
  cmsAppUrl: publicUrl("cms"),
  /** Shared platform Discord application — used to build the bot-install OAuth URL. */
  discordClientId: process.env.DISCORD_CLIENT_ID ?? "",
  /** Permissions integer requested in the bot-install URL (Manage Roles + Manage Nicknames). */
  discordBotInvitePermissions: process.env.DISCORD_BOT_INVITE_PERMISSIONS ?? "402653184",
  /** Where Discord redirects after the owner installs the bot (handled by the API callback). */
  discordInstallRedirectUri: `${publicUrl("api")}/v1/discord/installed`,
  /**
   * OpenTen8 Radio media server (LiveKit). `livekitHostUrl` is the server-side HTTP
   * endpoint the API uses for the room service client; leaving it unset turns voice off.
   * `livekitWsUrl` is the client-facing WS URL handed back in the join response so
   * browsers connect directly. The key/secret sign the short-lived access tokens and
   * authenticate server calls. Development defaults match `livekit.yaml`.
   */
  livekitHostUrl: (
    process.env.LIVEKIT_HOST_URL || (production ? "" : "http://localhost:7880")
  ).replace(/\/$/, ""),
  livekitWsUrl: process.env.LIVEKIT_WS_URL || publicUrl("voice").replace(/^http/, "ws"),
  livekitApiKey: process.env.LIVEKIT_API_KEY || (production ? "openten8" : "devkey"),
  livekitApiSecret:
    process.env.LIVEKIT_API_SECRET ||
    (production ? secretFor("livekit").toString("hex") : "devsecret_livekit_local_only_32chars")
};

/** Whether the shared Discord application id is configured (gates the install URL). */
export const discordConfigured = Boolean(env.discordClientId);

/** Whether there is a voice server. Gates the Radio media endpoints. */
export const livekitConfigured = Boolean(env.livekitHostUrl);
