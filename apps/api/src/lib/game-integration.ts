import type { EncryptedSecret, LiveServerState } from "@open8/types";

import { env } from "./env";

/** A short, non-secret summary of an ER:LC server. */
export interface ErlcServerSummary {
  name: string | null;
  currentPlayers: number;
  maxPlayers: number;
  internalServerId: string | null;
  authorizationUrl: string | null;
}

export type PrepareResult =
  | { ok: true; encrypted: EncryptedSecret; hint: string; server: ErlcServerSummary }
  | { ok: false; error: string };

export type TestResult = { ok: true; server: ErlcServerSummary } | { ok: false; error: string };

/** Longer than the integrations service waits for the game itself. */
const TIMEOUT_MS = 15_000;

function integrationsFetch(path: string, init?: RequestInit) {
  return fetch(`${env.integrationsServiceUrl}${path}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      "x-internal-secret": env.internalSecret,
      ...(init?.headers ?? {})
    }
  });
}

/**
 * Verify a raw ER:LC server key and get back its encrypted form. The decryption
 * key lives only in the integrations service — the API never holds it and only
 * ever persists the returned ciphertext.
 */
export async function prepareErlcKey(serverKey: string): Promise<PrepareResult> {
  const response = await integrationsFetch("/internal/erlc/prepare", {
    method: "POST",
    body: JSON.stringify({ serverKey })
  });
  if (!response.ok) {
    throw new Error(`integrations prepare failed with status ${response.status}`);
  }
  return (await response.json()) as PrepareResult;
}

/** Test a stored connection against the live ER:LC API (integrations decrypts). */
export async function testGameConnection(credentials: EncryptedSecret): Promise<TestResult> {
  const response = await integrationsFetch("/internal/connections/test", {
    method: "POST",
    body: JSON.stringify({ credentials })
  });
  if (!response.ok) {
    throw new Error(`integrations test failed with status ${response.status}`);
  }
  return (await response.json()) as TestResult;
}

/** What the game last told us, or null when no game server is connected. */
export async function loadLiveState(): Promise<LiveServerState | null> {
  const response = await integrationsFetch("/internal/live");
  if (!response.ok) {
    throw new Error(`integrations live state failed with status ${response.status}`);
  }
  return ((await response.json()) as { state: LiveServerState | null }).state;
}

export type CommandResult =
  | { ok: true }
  | { ok: false; error: string; status: number | null };

/**
 * Run an in-game command on a community's connected server (integrations decrypts
 * the key + calls the provider). Returns a structured result so the caller can map
 * rate-limit / rejected-key / offline errors to clear responses.
 */
export async function runGameCommand(
  command: string,
  credentials: EncryptedSecret
): Promise<CommandResult> {
  const response = await integrationsFetch("/internal/command", {
    method: "POST",
    body: JSON.stringify({ command, credentials })
  });
  if (!response.ok) {
    throw new Error(`integrations command failed with status ${response.status}`);
  }
  return (await response.json()) as CommandResult;
}
