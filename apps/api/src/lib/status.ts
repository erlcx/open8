import { db, schema } from "@open8/db";
import { publicUrl } from "@open8/service-config";
import type { ServiceReport, StatusCheck } from "@open8/types";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { env, livekitConfigured } from "./env";
import { getRoomService } from "./livekit";

type Community = typeof schema.community.$inferSelect;
type Key = StatusCheck["key"];
type Result = Omit<StatusCheck, "key" | "addresses">;

const TIMEOUT_MS = 6_000;

const ok: Result = { status: "ok", missing: [], message: null };
const off: Result = { status: "off", missing: [], message: null };
const failed = (message: string): Result => ({ status: "error", missing: [], message });
const unreachable = (message: string): Result => ({ status: "unreachable", missing: [], message });

function resultOf({ missing, problem }: ServiceReport): Result {
  if (problem) return { status: "error", missing, message: problem };
  return missing.length > 0 ? { status: "not_set_up", missing, message: null } : ok;
}

/** Ask one of our services how it's doing. */
async function ask<Report extends ServiceReport>(
  url: string
): Promise<{ report: Report } | { result: Result }> {
  try {
    const response = await fetch(url, {
      headers: { "x-internal-secret": env.internalSecret },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.status === 401) {
      return { result: failed("OPEN8_SECRET has to be the same for every service.") };
    }
    if (!response.ok) {
      return { result: failed(`It answered with status ${response.status}. Check the server's logs.`) };
    }
    return { report: (await response.json()) as Report };
  } catch {
    return { result: unreachable("It isn't answering. Check that it's running, and the server's logs.") };
  }
}

const askAuth = () =>
  ask<ServiceReport & { linkMissing: string[] }>(`${env.authServiceUrl}/internal/status`);

async function checkSignIn(auth: ReturnType<typeof askAuth>): Promise<Result> {
  const answer = await auth;
  return "result" in answer ? answer.result : resultOf(answer.report);
}

async function checkImages(): Promise<Result> {
  const answer = await ask(`${env.cdnServiceUrl}/v1/internal/status`);
  return "result" in answer ? answer.result : resultOf(answer.report);
}

async function checkDiscord(auth: ReturnType<typeof askAuth>): Promise<Result> {
  const answer = await ask(`${env.botServiceUrl}/internal/status`);
  if ("result" in answer) return answer.result;

  // Members link their Discord account through the auth service, which holds the secret.
  const signIn = await auth;
  const linkMissing = "report" in signIn ? signIn.report.linkMissing : [];
  const missing = [...new Set([...answer.report.missing, ...linkMissing])];
  const service = resultOf({ missing, problem: answer.report.problem });
  if (service.status !== "ok") return service;

  const servers = await db.query.discordConnections.findMany({
    where: isNull(schema.discordConnections.archivedAt)
  });
  if (servers.length === 0) {
    return { status: "not_set_up", missing: [], message: "The bot isn't in a Discord server yet." };
  }
  const broken = servers.find((server) => server.status === "error");
  return broken
    ? failed(`Roles don't sync in ${broken.guildName ?? "one of your Discord servers"}.`)
    : ok;
}

async function checkGameServer(community: Community): Promise<Result> {
  if (!community.cadEnabled) return off;

  const answer = await ask(`${env.integrationsServiceUrl}/internal/status`);
  const service = "result" in answer ? answer.result : resultOf(answer.report);
  if (service.status !== "ok") return service;

  const connection = await db.query.gameConnections.findFirst({
    where: and(
      eq(schema.gameConnections.provider, "erlc"),
      isNotNull(schema.gameConnections.credentials),
      isNull(schema.gameConnections.archivedAt)
    )
  });
  if (!connection || connection.status === "disconnected") {
    return { status: "not_set_up", missing: [], message: "No game server is connected." };
  }
  return connection.status === "error"
    ? failed(connection.lastError ?? "The last sync failed.")
    : ok;
}

/** The voice server is part of the Docker setup. Anywhere else it takes all four. */
const VOICE_SETTINGS = [
  "LIVEKIT_HOST_URL",
  "LIVEKIT_WS_URL",
  "LIVEKIT_API_KEY",
  "LIVEKIT_API_SECRET"
];

async function checkRadio(community: Community): Promise<Result> {
  if (!community.radioEnabled) return off;
  if (!livekitConfigured) {
    return resultOf({ missing: VOICE_SETTINGS.filter((name) => !process.env[name]), problem: null });
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      getRoomService().listRooms(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), TIMEOUT_MS);
      })
    ]);
    return ok;
  } catch (err) {
    const status = (err as { status?: number }).status;
    return status === 401 || status === 403
      ? failed("The voice server rejected LIVEKIT_API_KEY or LIVEKIT_API_SECRET.")
      : unreachable("Nothing answers at LIVEKIT_HOST_URL. Check that the voice server is running.");
  } finally {
    clearTimeout(timer);
  }
}

const addresses: Partial<Record<Key, string[]>> = {
  sign_in: [`${publicUrl("auth")}/callback`],
  discord: [`${publicUrl("auth")}/link/discord/callback`, env.discordInstallRedirectUri],
  radio: [`${publicUrl("api")}/v1/radio/webhook`]
};

/** What the site is connected to, checked live. Only the parts in `keys`. */
export async function checkStatus(community: Community, keys: Key[]): Promise<StatusCheck[]> {
  const auth = askAuth();
  const checks: Record<Key, () => Promise<Result>> = {
    sign_in: () => checkSignIn(auth),
    discord: () => checkDiscord(auth),
    game_server: () => checkGameServer(community),
    radio: () => checkRadio(community),
    images: checkImages
  };
  return Promise.all(
    keys.map(async (key) => ({ key, ...(await checks[key]()), addresses: addresses[key] ?? [] }))
  );
}
