import type { FastifyReply } from "fastify";

import { env } from "./env";

export function parseCookies(header?: string) {
  const cookies = new Map<string, string>();

  if (!header) {
    return cookies;
  }

  for (const part of header.split(";")) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = part.slice(0, separatorIndex).trim();
    const value = part.slice(separatorIndex + 1).trim();
    try {
      cookies.set(key, decodeURIComponent(value));
    } catch {
      // Another site on the same domain can set a cookie that doesn't decode. Skip it.
    }
  }

  return cookies;
}

const secure = env.authUrl.startsWith("https:");

export function createCookie(name: string, value: string, maxAgeSeconds: number) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${maxAgeSeconds}`,
    "HttpOnly",
    "SameSite=Lax"
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(name: string) {
  return createCookie(name, "", 0);
}

export function setCookies(reply: FastifyReply, cookies: string[]) {
  reply.header("set-cookie", cookies);
}
