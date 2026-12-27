import { db, pool, schema } from "@openten8/db";
import type { ServiceReport, StatusCheck } from "@openten8/types";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { env, livekitConfigured } from "./env";
import { getRoomService } from "./livekit";

type Community = typeof schema.community.$inferSelect;
type Result = Omit<StatusCheck, "key">;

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
      return { result: failed("OPENTEN8_SECRET has to be the same for every service.") };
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

async function checkDatabase(): Promise<Result> {
  await pool.query("select 1");
  return ok;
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
  return resultOf({ missing, problem: answer.report.problem });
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

async function checkRadio(community: Community): Promise<Result> {
  if (!community.radioEnabled) return off;
  if (!livekitConfigured) {
    return resultOf({ missing: ["LIVEKIT_HOST_URL"], problem: null });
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

/** Every part of the suite, checked live. */
export async function checkStatus(community: Community): Promise<StatusCheck[]> {
  const auth = askAuth();
  const signIn = auth.then((answer) =>
    "result" in answer ? answer.result : resultOf(answer.report)
  );
  const checks: [StatusCheck["key"], Promise<Result>][] = [
    ["database", checkDatabase()],
    ["sign_in", signIn],
    ["images", checkImages()],
    ["discord", checkDiscord(auth)],
    ["game_server", checkGameServer(community)],
    ["radio", checkRadio(community)]
  ];
  return Promise.all(checks.map(async ([key, result]) => ({ key, ...(await result) })));
}
