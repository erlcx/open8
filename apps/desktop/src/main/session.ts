import { net, session, type Session } from "electron";

import type { ShellUser } from "../shared/contract";
import { imageUrl, type Server } from "./servers";

const SESSION_COOKIE = "openten8_session";
const LOGOUT_TIMEOUT_MS = 5_000;

/** What a community's pages may use. Radio needs the microphone; nothing needs a camera. */
const ALLOWED_PERMISSIONS = new Set([
  "media",
  "speaker-selection",
  "clipboard-sanitized-write",
  "local-network-access",
  "local-network",
  "loopback-network"
]);

const guarded = new Set<string>();

/**
 * One persistent partition per community, shared by its product views: signing in once
 * covers CMS, CAD and Radio, survives restarts (`persist:`), and stays out of reach of
 * every other community.
 */
export function partitionFor(server: Server): string {
  const partition = `persist:${server.url.replace(/[^a-z0-9.-]+/gi, "_")}`;
  if (!guarded.has(partition)) {
    guarded.add(partition);
    guardPermissions(session.fromPartition(partition), server);
  }
  return partition;
}

function partitionSession(server: Server): Session {
  return session.fromPartition(partitionFor(server));
}

/** Electron grants every permission to every page unless told otherwise. */
function guardPermissions(target: Session, server: Server): void {
  const origins = new Set(Object.values(server.productUrls).map((url) => new URL(url).origin));
  const allowed = (permission: string, page: string) =>
    ALLOWED_PERMISSIONS.has(permission) && URL.canParse(page) && origins.has(new URL(page).origin);

  target.setPermissionCheckHandler((_contents, permission, origin) => allowed(permission, origin));
  target.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const wantsCamera = "mediaTypes" in details && details.mediaTypes?.includes("video");
    callback(!wantsCamera && allowed(permission, details.requestingUrl));
  });
}

/** The session token of whoever is signed in to this community. */
export async function sessionCookieHeader(server: Server): Promise<string | null> {
  const [cookie] = await partitionSession(server).cookies.get({ name: SESSION_COOKIE });
  return cookie ? `${cookie.name}=${cookie.value}` : null;
}

/**
 * Inject the session token redeemed from the auth service into the shared partition.
 * `httpOnly` is set (Electron's cookie API can, unlike page JS) so the cookie behaves
 * exactly like the one the web flow sets.
 */
export async function setSessionCookie(
  server: Server,
  token: string,
  maxAgeSeconds: number
): Promise<void> {
  // No `domain`, so the cookie goes to this exact host and not to its neighbours.
  await partitionSession(server).cookies.set({
    url: server.url,
    name: SESSION_COOKIE,
    value: token,
    path: "/",
    httpOnly: true,
    secure: server.url.startsWith("https:"),
    sameSite: "lax",
    expirationDate: Math.floor(Date.now() / 1000) + maxAgeSeconds
  });
}

/**
 * The three genuinely different answers to "is there a session?". Collapsing the
 * transport failure into `unauthorized` made an offline start look like a signed-out
 * one, so the shell offered a browser login that could not succeed either.
 */
export type SessionProbe =
  | { status: "ok"; user: ShellUser }
  | { status: "unauthorized" }
  | { status: "unreachable" };

interface SessionResponse {
  user?: { id?: unknown; name?: unknown; image?: unknown; email?: unknown };
  account?: { robloxUsername?: unknown; email?: unknown };
}

/**
 * Probe a community's auth service for the current session using its partition's cookies.
 * Uses `net.request` bound to the shared partition so the httpOnly cookie is
 * attached automatically.
 */
export async function probeSession(server: Server): Promise<SessionProbe> {
  return new Promise((resolve) => {
    const request = net.request({
      method: "GET",
      url: `${server.authUrl}/session`,
      session: partitionSession(server),
      useSessionCookies: true
    });
    let body = "";
    request.on("response", (response) => {
      response.on("data", (chunk) => (body += chunk.toString()));
      response.on("end", () => {
        const status = response.statusCode;
        if (status === 401 || status === 403) return resolve({ status: "unauthorized" });
        if (status !== 200) return resolve({ status: "unreachable" });
        try {
          const parsed = JSON.parse(body) as SessionResponse;
          const user = parsed.user;
          if (typeof user?.id !== "string" || typeof user.name !== "string") {
            return resolve({ status: "unauthorized" });
          }
          resolve({
            status: "ok",
            user: {
              id: user.id,
              name: user.name,
              image: typeof user.image === "string" ? imageUrl(server, user.image) : null,
              username:
                typeof parsed.account?.robloxUsername === "string"
                  ? parsed.account.robloxUsername
                  : null,
              email:
                typeof user.email === "string"
                  ? user.email
                  : typeof parsed.account?.email === "string"
                    ? parsed.account.email
                    : null
            }
          });
        } catch {
          resolve({ status: "unreachable" });
        }
      });
    });
    request.on("error", () => resolve({ status: "unreachable" }));
    request.end();
  });
}

/**
 * Wipe everything a community's partition kept for the account that just signed out.
 * The cookie alone is not the session's footprint: Radio's device settings and
 * per-user volumes, cached API responses and IndexedDB all live in the partition
 * and would otherwise greet the next account on this machine.
 */
export async function clearBrowsingData(server: Server): Promise<void> {
  await partitionSession(server)
    .clearStorageData({
      storages: ["localstorage", "indexdb", "cachestorage", "cookies"]
    })
    .catch(() => {});
}

/** Call the auth service to invalidate the session server-side (best-effort). */
export async function serverLogout(server: Server): Promise<void> {
  await new Promise<void>((resolve) => {
    const request = net.request({
      method: "POST",
      url: `${server.authUrl}/logout`,
      session: partitionSession(server),
      useSessionCookies: true
    });
    // An unreachable server mustn't hold up signing out on this computer.
    const timeout = setTimeout(() => {
      request.abort();
      resolve();
    }, LOGOUT_TIMEOUT_MS);
    const done = () => {
      clearTimeout(timeout);
      resolve();
    };
    request.on("response", (response) => {
      response.on("data", () => {});
      response.on("end", done);
    });
    request.on("error", done);
    request.end();
  });
}
