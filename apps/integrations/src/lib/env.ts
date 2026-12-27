import { internalSecret, serviceUrl, siteOrigins } from "@open8/service-config";

/** How long to wait for the game or another service before giving up. */
export const REQUEST_TIMEOUT_MS = 10_000;

export const env = {
  port: Number(process.env.PORT ?? 4004),
  corsOrigins: siteOrigins,
  /** Platform API — used to enforce CAD access on the live read/stream routes. */
  apiServiceUrl: serviceUrl("API_SERVICE_URL"),
  /** Required on the server-to-server internal routes. */
  internalSecret,
  /** ER:LC PRC V2 API base. */
  erlcApiBase: (process.env.ERLC_API_BASE ?? "https://api.erlc.gg").replace(/\/$/, ""),
  /**
   * Optional ER:LC public-application global key. PRC expects the raw key in the
   * `Authorization` header, and uses it for app identity/rate limits.
   */
  erlcGlobalApiKey: process.env.ERLC_GLOBAL_API_KEY ?? "",
  /** Optional ER:LC public application id, used to build owner authorization links. */
  erlcAppId: process.env.ERLC_APP_ID ?? ""
};
