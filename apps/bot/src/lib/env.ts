import { internalSecret, publicUrl, serviceUrl, siteOrigins } from "@openten8/service-config";

export const env = {
  port: Number(process.env.PORT ?? 4003),
  corsOrigins: siteOrigins,
  /** CMS frontend URL, surfaced in slash-command replies that point members to the link flow. */
  cmsAppUrl: publicUrl("cms"),
  /**
   * Platform API base. Slash commands and gateway events resolve and act through
   * the API's `/internal/discord/*` routes (same shared secret, other direction) —
   * the bot never reads CMS domain tables itself.
   */
  apiServiceUrl: serviceUrl("API_SERVICE_URL"),
  /** The shared platform Discord application. */
  discordClientId: process.env.DISCORD_CLIENT_ID ?? "",
  /** The shared platform bot token. Required for any Discord operation. */
  discordBotToken: process.env.DISCORD_BOT_TOKEN ?? "",
  /** Required on the internal routes the API and auth call to trigger syncs. */
  internalSecret
};

/** Whether the bot has the credentials it needs to talk to Discord. */
export const discordConfigured = Boolean(env.discordClientId && env.discordBotToken);
