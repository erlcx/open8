import { createHmac } from "node:crypto";

/** Built services always count as production: tsup sets NODE_ENV when it bundles them. */
const production = process.env.NODE_ENV === "production";

const DEVELOPMENT_SECRET = "openten8-development-secret-never-used-in-production";
const MIN_SECRET_LENGTH = 32;

function readSecret(): string {
  const secret = process.env.OPENTEN8_SECRET?.trim();
  if (!secret) {
    if (production) {
      throw new Error("Set OPENTEN8_SECRET to a long random value: openssl rand -hex 32");
    }
    return DEVELOPMENT_SECRET;
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`OPENTEN8_SECRET must be at least ${MIN_SECRET_LENGTH} characters long`);
  }
  return secret;
}

const secret = readSecret();

/**
 * The 32-byte key for one purpose, worked out from `OPENTEN8_SECRET`. Renaming a
 * purpose changes its key, and anything encrypted with the old one becomes unreadable.
 */
export function secretFor(purpose: "internal" | "game-server-keys" | "livekit"): Buffer {
  return createHmac("sha256", secret).update(purpose).digest();
}

/** Sent as `x-internal-secret` when one service calls another. */
export const internalSecret = secretFor("internal").toString("hex");

function readSiteUrl(): string | null {
  const value = process.env.OPENTEN8_URL?.trim();
  if (!value) {
    if (production) {
      throw new Error(
        "Set OPENTEN8_URL to the address people will open, for example https://cad.example.com"
      );
    }
    return null;
  }
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.pathname !== "/" || url.search || url.hash) {
    throw new Error(
      `OPENTEN8_URL must be an address with nothing after the domain, like https://cad.example.com (got "${value}")`
    );
  }
  return url.origin;
}

const siteUrl = readSiteUrl();

/** Where each part answers under `pnpm dev`, when there's no single site address. */
const developmentUrls = {
  api: "http://localhost:4000",
  auth: "http://localhost:4001",
  cms: "http://localhost:5174/cms",
  voice: "http://localhost:7880"
};

/** The address browsers use for one part of the site. */
export function publicUrl(part: keyof typeof developmentUrls): string {
  return siteUrl ? `${siteUrl}/${part}` : developmentUrls[part];
}

/** Origins the web apps are served from. Sign-in only returns people to these. */
export const siteOrigins = siteUrl
  ? [siteUrl]
  : (
      process.env.CORS_ORIGIN ??
      [4173, 5173, 5174, 5175, 5177].map((port) => `http://localhost:${port}`).join(",")
    )
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean);

const services = {
  API_SERVICE_URL: 4000,
  AUTH_SERVICE_URL: 4001,
  CDN_SERVICE_URL: 4002,
  BOT_SERVICE_URL: 4003,
  INTEGRATIONS_SERVICE_URL: 4004
};

/**
 * The address the other services use for this one. They all run on one machine, so the
 * variable only needs setting when a service listens somewhere else.
 */
export function serviceUrl(name: keyof typeof services): string {
  return (process.env[name] || `http://127.0.0.1:${services[name]}`).replace(/\/$/, "");
}
