import type { EncryptedSecret } from "@open8/types";

import { env, REQUEST_TIMEOUT_MS } from "./env";

export interface GameConnectionTarget {
  id: string;
  provider: "erlc" | "custom";
  status: "disconnected" | "connected" | "error";
  credentials: EncryptedSecret | null;
  settings: Record<string, unknown>;
}

function call(path: string, init?: RequestInit) {
  return fetch(`${env.apiServiceUrl}${path}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      "x-internal-secret": env.internalSecret,
      ...(init?.headers ?? {})
    }
  });
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await call(path, init);
  if (!response.ok) throw new Error(`platform API ${path} failed with status ${response.status}`);
  return (await response.json()) as T;
}

export async function pollTargets(): Promise<GameConnectionTarget[]> {
  const result = await json<{ connections: GameConnectionTarget[] }>(
    "/internal/integrations/poll-targets"
  );
  return result.connections;
}

export async function reportConnectionHealth(
  connectionId: string,
  status: "connected" | "error",
  error?: string
) {
  await json(`/internal/integrations/connections/${connectionId}/health`, {
    method: "POST",
    body: JSON.stringify({ status, error })
  });
}

/** The connected game server, if there is one. */
export async function gameConnection(): Promise<GameConnectionTarget | null> {
  const result = await json<{ connection: GameConnectionTarget | null }>(
    "/internal/integrations/connection"
  );
  return result.connection;
}

export interface ChatCommand {
  robloxId: string;
  text: string;
  place: { postal?: string; street?: string; building?: string } | null;
}

/** Report an event the game sent, and get what to tell the member who typed a command. */
export async function reportGameEvent(
  connectionId: string,
  command: ChatCommand | null
): Promise<string | null> {
  const result = await json<{ reply: string | null }>(
    `/internal/integrations/connections/${connectionId}/event`,
    { method: "POST", body: JSON.stringify(command ? { command } : {}) }
  );
  return result.reply;
}
