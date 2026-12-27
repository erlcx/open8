import type { IncomingCall, LivePlayer, LiveServerState, LiveVehicle } from "@open8/types";

import { env, REQUEST_TIMEOUT_MS } from "../lib/env";
import { applyErlcEvent } from "./erlc-webhook";
import { asArray, asNumber, asRecord, asString, callExternalId, splitNameId } from "./normalize";
import type { GameProvider, ProviderContext } from "./types";

/** A short, non-secret summary of an ER:LC server (returned by verify/test). */
export interface ErlcServerSummary {
  name: string | null;
  currentPlayers: number;
  maxPlayers: number;
  internalServerId: string | null;
  authorizationUrl: string | null;
}

/** An error talking to the ER:LC PRC API. Carries the HTTP status + Retry-After. */
export class ErlcError extends Error {
  readonly status: number | null;
  readonly retryAfter: number | null;
  readonly prcCode: number | null;
  readonly authorizationUrl: string | null;

  constructor(
    message: string,
    status: number | null = null,
    retryAfter: number | null = null,
    prcCode: number | null = null,
    authorizationUrl: string | null = null
  ) {
    super(message);
    this.name = "ErlcError";
    this.status = status;
    this.retryAfter = retryAfter;
    this.prcCode = prcCode;
    this.authorizationUrl = authorizationUrl;
  }
}

/** PRC's code for a private server that isn't running, i.e. nobody is in it. */
export const SERVER_OFFLINE = 3002;

interface PrcErrorPayload {
  code: number | null;
  message: string | null;
}

function extractInternalServerId(serverKey: string): string | null {
  const separator = serverKey.indexOf("-");
  if (separator <= 0 || separator >= serverKey.length - 1) {
    return null;
  }

  const internalServerId = serverKey.slice(separator + 1).trim();
  return internalServerId.length > 0 ? internalServerId : null;
}

function authorizationUrl(serverKey: string): string | null {
  const internalServerId = extractInternalServerId(serverKey);
  if (!env.erlcAppId || !internalServerId) {
    return null;
  }

  return `https://api.erlc.gg/server-owners/server/${encodeURIComponent(
    internalServerId
  )}/authorize/${encodeURIComponent(env.erlcAppId)}`;
}

async function readPrcError(response: Response): Promise<PrcErrorPayload> {
  try {
    const payload = (await response.json()) as { code?: unknown; message?: unknown; error?: unknown };
    return {
      code: typeof payload.code === "number" ? payload.code : null,
      message: typeof payload.message === "string" ? payload.message : null
    };
  } catch {
    return { code: null, message: null };
  }
}

function prcErrorMessage(payload: PrcErrorPayload, status: number, commandAuthorizationUrl: string | null) {
  switch (payload.code) {
    case 2000:
      return "ER:LC did not receive a server key.";
    case 2001:
      return "The ER:LC server key is incorrectly formatted. Paste the full Server-Key from the in-game ER:LC API settings.";
    case 2002:
      return "The ER:LC server key is invalid or expired. Regenerate it in the ER:LC API settings and try again.";
    case 2003:
      return "The ERLC_GLOBAL_API_KEY configured for this app is invalid. Remove it or regenerate the global key in the PRC API dashboard.";
    case 2004:
      return "This ER:LC server key is banned from accessing the API.";
    case 3001:
      return "ER:LC rejected the command body.";
    case SERVER_OFFLINE:
      return "The private server is currently offline.";
    case 4000:
      return commandAuthorizationUrl
        ? `This app is not authorized to run commands on this server. Authorize it here: ${commandAuthorizationUrl}`
        : "This app is not authorized to run commands on this server.";
    case 4001:
      return "Rate limited by the ER:LC API";
    case 4002:
      return "ER:LC blocked that restricted command.";
    case 4003:
      return "ER:LC rejected that message.";
    case 9999:
      return "The ER:LC in-game API module is out of date. Kick all players from the private server, then try again.";
    default:
      return payload.message ?? `ER:LC API returned status ${status}`;
  }
}

/**
 * Request against the PRC V2 API with the per-server `server-key` header (and
 * the optional global app key in `Authorization`). Throws {@link ErlcError} with
 * PRC's v2 error code when available so callers can distinguish a bad server key
 * from a bad app key or missing owner authorization.
 */
async function erlcRequest(serverKey: string, path: string, init?: RequestInit): Promise<Response> {
  const headers: Record<string, string> = {
    "server-key": serverKey,
    ...((init?.headers as Record<string, string> | undefined) ?? {})
  };
  if (env.erlcGlobalApiKey) {
    headers.Authorization = env.erlcGlobalApiKey;
  }

  let response: Response;
  try {
    response = await fetch(`${env.erlcApiBase}${path}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...init,
      headers
    });
  } catch (err) {
    throw new ErlcError(`Could not reach the ER:LC API: ${(err as Error).message}`);
  }

  if (!response.ok) {
    const retryAfter = Number(response.headers.get("Retry-After")) || null;
    const payload = await readPrcError(response);
    const commandAuthorizationUrl = path === "/v2/server/command" ? authorizationUrl(serverKey) : null;
    throw new ErlcError(
      prcErrorMessage(payload, response.status, commandAuthorizationUrl),
      response.status,
      retryAfter,
      payload.code,
      commandAuthorizationUrl
    );
  }

  return response;
}

async function erlcGet(serverKey: string, path: string): Promise<unknown> {
  const response = await erlcRequest(serverKey, path);
  return response.json();
}

function normalizePlayers(raw: unknown): LivePlayer[] {
  return asArray(raw).map((entry) => {
    const player = asRecord(entry);
    const { name, id } = splitNameId(player.Player);
    const location = player.Location ? asRecord(player.Location) : null;
    const callsign = asString(player.Callsign);
    return {
      robloxId: id,
      name,
      team: asString(player.Team),
      callsign: callsign.length > 0 ? callsign : null,
      permission: asString(player.Permission) || "Normal",
      wantedLevel: asNumber(player.WantedStars),
      location: location
        ? {
            x: asNumber(location.LocationX),
            z: asNumber(location.LocationZ),
            postal: asString(location.PostalCode) || undefined,
            street: asString(location.StreetName) || undefined,
            building: asString(location.BuildingNumber) || undefined
          }
        : null
    };
  });
}

function normalizeVehicles(raw: unknown): LiveVehicle[] {
  return asArray(raw).map((entry) => {
    const vehicle = asRecord(entry);
    return {
      plate: asString(vehicle.Plate),
      owner: asString(vehicle.Owner),
      name: asString(vehicle.Name),
      colorHex: asString(vehicle.ColorHex) || undefined,
      colorName: asString(vehicle.ColorName) || undefined,
      texture: asString(vehicle.Texture) || undefined
    };
  });
}

function normalizeCalls(raw: unknown): IncomingCall[] {
  return asArray(raw).map((entry) => {
    const call = asRecord(entry);
    const callNumber = asNumber(call.CallNumber);
    const caller = call.Caller;
    const position = asArray(call.Position);
    const startedAt = call.StartedAt
      ? new Date(asNumber(call.StartedAt) * 1000).toISOString()
      : new Date().toISOString();
    return {
      externalId: callExternalId(callNumber, call.StartedAt),
      callNumber,
      callerRobloxId: caller === null || caller === undefined ? null : String(caller),
      team: asString(call.Team) || null,
      description: asString(call.Description),
      startedAt,
      position:
        position.length >= 2 ? { x: asNumber(position[0]), z: asNumber(position[1]) } : null,
      // ER:LC often ships the coordinates empty but still names the place; that
      // descriptor is what a dispatcher actually needs to read out.
      positionDescriptor: asString(call.PositionDescriptor) || null,
      playerRobloxIds: normalizeCallPlayers(call.Players),
      clearedAt: null
    };
  });
}

/** The Roblox ids attached to an in-game call (entries are ids or "Name:Id"). */
function normalizeCallPlayers(raw: unknown): string[] {
  const ids: string[] = [];
  for (const entry of asArray(raw)) {
    if (typeof entry === "number") {
      ids.push(String(entry));
      continue;
    }
    const { id } = splitNameId(entry);
    if (id) ids.push(id);
  }
  return ids;
}

/**
 * Verify a server key with a base `GET /v2/server`. Returns a summary on success,
 * or a structured failure (rejected key, unreachable API) — used by the API's
 * connect/rotate/test flows. Never throws for an expected API failure.
 */
export async function verifyErlcKey(
  serverKey: string
): Promise<{ ok: true; server: ErlcServerSummary } | { ok: false; error: string }> {
  try {
    const data = asRecord(await erlcGet(serverKey, "/v2/server"));
    return {
      ok: true,
      server: {
        name: asString(data.Name) || null,
        currentPlayers: asNumber(data.CurrentPlayers),
        maxPlayers: asNumber(data.MaxPlayers),
        internalServerId: extractInternalServerId(serverKey),
        authorizationUrl: authorizationUrl(serverKey)
      }
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown ER:LC error" };
  }
}

/**
 * Pull a full normalized snapshot. Follows the documented combined-flags contract
 * (`?Players&Vehicles&Queue&EmergencyCalls=true`); the exact transport is the one
 * place to revisit against a live server. Throws {@link ErlcError} on failure so
 * the poller can record health + back off.
 */
export async function fetchErlcState(serverKey: string): Promise<LiveServerState> {
  const data = asRecord(
    await erlcGet(serverKey, "/v2/server?Players=true&Vehicles=true&Queue=true&EmergencyCalls=true")
  );
  return {
    provider: "erlc",
    online: true,
    players: normalizePlayers(data.Players),
    vehicles: normalizeVehicles(data.Vehicles),
    incomingCalls: normalizeCalls(data.EmergencyCalls),
    queue: asArray(data.Queue).length,
    fetchedAt: new Date().toISOString()
  };
}

/**
 * Run an in-game command via `POST /v2/server/command`. Throws {@link ErlcError}
 * so the command proxy can surface rate-limit / rejected-key / offline errors
 * clearly.
 */
export async function runErlcCommand(serverKey: string, command: string): Promise<void> {
  await erlcRequest(serverKey, "/v2/server/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command })
  });
}

/** The ER:LC adapter as a {@link GameProvider}. */
export const erlcProvider: GameProvider = {
  id: "erlc",
  fetchState: (context: ProviderContext) => fetchErlcState(context.serverKey),
  applyEvent: (current, event) => applyErlcEvent(current, event),
  runCommand: (context: ProviderContext, command: string) => runErlcCommand(context.serverKey, command)
};
