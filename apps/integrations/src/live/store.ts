import type { IncomingCall, LivePlayer, LiveServerState } from "@open8/types";

/**
 * How long an in-game 911 stays in the tray after the game stops reporting it.
 * ER:LC drops a call as soon as it despawns in-game, which used to make it
 * disappear from dispatch mid-triage; it is kept (marked cleared) this long so a
 * dispatcher can still read and convert it.
 */
const CLEARED_CALL_RETENTION_MS = 15 * 60 * 1000;

/**
 * Ephemeral, in-memory live state — the latest snapshot, written by the
 * poller and merged by verified webhooks. This is intentionally not durable (a
 * Redis/multi-instance store is a later scaling concern, same as the bot's "no
 * durable queue yet"); a restart simply repopulates on the next poll.
 */
let live: LiveServerState | null = null;

export type LiveListener = (state: LiveServerState | null) => void;

/** One listener per connected CAD client, for the SSE transport. */
const listeners = new Set<LiveListener>();

/** Subscribe to live updates; returns an unsubscribe function. */
export function subscribeLive(listener: LiveListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Whether a player is in the connected server. Someone who only just joined isn't in the
 * snapshot yet, so this waits for the next one before saying no.
 */
export async function isPlayerInServer(robloxId: string, waitMs = 20_000): Promise<boolean> {
  const isIn = (state: LiveServerState | null) =>
    Boolean(state?.players.some((player) => player.robloxId === robloxId));
  if (isIn(live)) return true;
  return new Promise((resolve) => {
    const finish = (answer: boolean) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(answer);
    };
    const timer = setTimeout(() => finish(false), waitMs);
    const unsubscribe = subscribeLive((state) => isIn(state) && finish(true));
  });
}

function publish(next: LiveServerState | null) {
  live = next;
  for (const listener of listeners) listener(next);
}

export function setLiveState(state: LiveServerState): void {
  const previous = live;
  const merged = mergeIncomingCalls(previous?.incomingCalls ?? [], state.incomingCalls);
  publish({
    ...state,
    incomingCalls: freezeCallerPlaces(previous?.incomingCalls ?? [], merged, state.players)
  });
}

/**
 * Pin each call to where its caller was when we first saw it. A call we already
 * know keeps the place it was given; a call seen for the first time takes the
 * caller's current position. The store is the only place this happens, so both
 * the poller and the webhook path get the same frozen answer.
 */
function freezeCallerPlaces(
  previous: IncomingCall[],
  calls: IncomingCall[],
  players: LivePlayer[]
): IncomingCall[] {
  const known = new Map(previous.map((call) => [call.externalId, call.callerPlace]));
  return calls.map((call) => {
    if (call.callerPlace !== undefined && call.callerPlace !== null) return call;
    const remembered = known.get(call.externalId);
    if (remembered !== undefined) return { ...call, callerPlace: remembered };
    const caller = call.callerRobloxId
      ? players.find((player) => player.robloxId === call.callerRobloxId)
      : undefined;
    const location = caller?.location;
    return {
      ...call,
      callerPlace: location
        ? { postal: location.postal, street: location.street, building: location.building }
        : null
    };
  });
}

/**
 * Fold a fresh snapshot's in-game calls onto what we already knew: calls still
 * reported by the game stay live, calls that disappeared are marked cleared and
 * kept for {@link CLEARED_CALL_RETENTION_MS} before being dropped.
 */
function mergeIncomingCalls(previous: IncomingCall[], incoming: IncomingCall[]): IncomingCall[] {
  const now = Date.now();
  const live = new Map(incoming.map((call) => [call.externalId, { ...call, clearedAt: null }]));

  const retained: IncomingCall[] = [];
  for (const call of previous) {
    if (live.has(call.externalId)) continue;
    const clearedAt = call.clearedAt ?? new Date(now).toISOString();
    if (now - new Date(clearedAt).getTime() > CLEARED_CALL_RETENTION_MS) continue;
    retained.push({ ...call, clearedAt });
  }

  return [...live.values(), ...retained].sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
}

export function getLiveState(): LiveServerState | null {
  return live;
}

/** The game server is known but not running: nobody is in it and its calls are gone. */
export function setServerOffline(provider: LiveServerState["provider"]): void {
  publish({
    provider,
    online: false,
    players: [],
    vehicles: [],
    incomingCalls: [],
    queue: 0,
    fetchedAt: new Date().toISOString()
  });
}

/** No game server is connected any more. */
export function clearLiveState(): void {
  if (live) publish(null);
}

/**
 * Merge a partial update (from a verified webhook) onto the current snapshot.
 * Returns null when there is no snapshot yet — webhooks enrich a polled snapshot
 * between polls; they don't bootstrap one (the poller owns full state).
 */
export function applyLivePartial(partial: Partial<LiveServerState>): LiveServerState | null {
  const current = live;
  if (!current) {
    return null;
  }
  const next: LiveServerState = {
    ...current,
    ...partial,
    fetchedAt: new Date().toISOString()
  };
  if (partial.incomingCalls) {
    next.incomingCalls = freezeCallerPlaces(
      current.incomingCalls,
      partial.incomingCalls,
      partial.players ?? current.players
    );
  }
  publish(next);
  return next;
}
