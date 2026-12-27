import type { FastifyReply, FastifyRequest } from "fastify";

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
    cookies.set(key, decodeURIComponent(value));
  }

  return cookies;
}

export function serializeCookie(
  name: string,
  value: string,
  options: {
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: "Lax" | "Strict" | "None";
    maxAge?: number;
    expires?: Date;
  } = {}
) {
  const parts = [`${name}=${encodeURIComponent(value)}`];

  parts.push(`Path=${options.path ?? "/"}`);

  if (typeof options.maxAge === "number") {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }

  if (options.expires) {
    parts.push(`Expires=${options.expires.toUTCString()}`);
  }

  if (options.httpOnly) {
    parts.push("HttpOnly");
  }

  if (options.secure) {
    parts.push("Secure");
  }

  parts.push(`SameSite=${options.sameSite ?? "Lax"}`);

  return parts.join("; ");
}

export function clearCookie(name: string, secure: boolean) {
  return serializeCookie(name, "", {
    path: "/",
    httpOnly: true,
    secure,
    sameSite: "Lax",
    expires: new Date(0),
    maxAge: 0
  });
}

export function isSecureRequest(request: FastifyRequest) {
  return request.protocol === "https" || request.headers["x-forwarded-proto"] === "https";
}

export function setCookies(reply: FastifyReply, cookies: string[]) {
  reply.header("set-cookie", cookies);
}
