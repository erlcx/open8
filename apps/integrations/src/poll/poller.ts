import type { FastifyBaseLogger } from "fastify";

import { decryptSecret } from "../lib/crypto";
import { ErlcError, SERVER_OFFLINE } from "../providers/erlc";
import { getProvider } from "../providers/registry";
import { clearLiveState, setLiveState, setServerOffline } from "../live/store";
import {
  pollTargets,
  reportConnectionHealth,
  type GameConnectionTarget
} from "../lib/platform-api";

const DEFAULT_INTERVAL_MS = 15_000;
const ERROR_BACKOFF_MS = 60_000;
const MAX_CONCURRENCY = 4;

/** Per-connection backoff: epoch ms before which we must not poll it again. */
const backoffUntil = new Map<string, number>();

export interface PollerHandle {
  stop: () => void;
}

/**
 * Start the live poller. Loads every connected ER:LC connection each tick,
 * refreshes the in-memory live state, and records sync health on the row. One
 * connection's failure never stops the loop.
 */
export function startPoller(log: FastifyBaseLogger): PollerHandle {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;

  const tick = async () => {
    try {
      await pollOnce(log);
    } catch (err) {
      log.error({ err }, "game poll tick failed");
    }
    if (!stopped) {
      timer = setTimeout(tick, DEFAULT_INTERVAL_MS);
    }
  };

  log.info("game poller started");
  void tick();

  return {
    stop: () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
    }
  };
}

async function pollOnce(log: FastifyBaseLogger): Promise<void> {
  const connections = await pollTargets();
  if (connections.length === 0) clearLiveState();

  const now = Date.now();
  const due = connections.filter((connection) => (backoffUntil.get(connection.id) ?? 0) <= now);

  for (let i = 0; i < due.length; i += MAX_CONCURRENCY) {
    const batch = due.slice(i, i + MAX_CONCURRENCY);
    await Promise.all(batch.map((connection) => pollConnection(connection, log)));
  }
}

async function pollConnection(connection: GameConnectionTarget, log: FastifyBaseLogger): Promise<void> {
  if (!connection.credentials) {
    return;
  }

  const provider = getProvider(connection.provider);
  if (!provider?.fetchState) {
    return; // push-based / unregistered provider — nothing to poll
  }

  let serverKey: string;
  try {
    serverKey = decryptSecret(connection.credentials);
  } catch (err) {
    log.error({ err, connectionId: connection.id }, "failed to decrypt stored server key");
    await markError(connection.id, "Stored server key could not be decrypted");
    backoffUntil.set(connection.id, Date.now() + ERROR_BACKOFF_MS);
    return;
  }

  try {
    const state = await provider.fetchState({
      serverKey,
      settings: connection.settings ?? {}
    });
    setLiveState(state);
    backoffUntil.delete(connection.id);
    await reportConnectionHealth(connection.id, "connected");
  } catch (err) {
    if (err instanceof ErlcError && err.status === 429) {
      const waitMs = (err.retryAfter ?? 30) * 1000;
      backoffUntil.set(connection.id, Date.now() + waitMs);
      log.warn({ connectionId: connection.id, waitMs }, "ER:LC rate limited; backing off");
      return; // leave status as-is; this isn't a connection error
    }
    if (err instanceof ErlcError && err.prcCode === SERVER_OFFLINE) {
      // The key works and the server is just empty, so keep checking at the normal pace.
      setServerOffline(provider.id);
      backoffUntil.delete(connection.id);
      await reportConnectionHealth(connection.id, "connected");
      return;
    }
    const message = err instanceof Error ? err.message : "Unknown error";
    // A refused key won't fix itself. Anything else may be a hiccup, so keep the last state.
    if (err instanceof ErlcError && (err.status === 401 || err.status === 403)) {
      setServerOffline(provider.id);
    }
    await markError(connection.id, message);
    backoffUntil.set(connection.id, Date.now() + ERROR_BACKOFF_MS);
    log.warn({ connectionId: connection.id, err }, "ER:LC poll failed");
  }
}

async function markError(connectionId: string, message: string): Promise<void> {
  await reportConnectionHealth(connectionId, "error", message);
}
