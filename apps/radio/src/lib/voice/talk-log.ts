import type { FloorHolder } from "./floor";

/** Someone who talked and stopped. */
export interface TalkLogEntry {
  membershipId: string;
  /** Callsign, or their name without one. Kept, because they may leave the channel. */
  label: string;
  endedAt: number;
}

const KEPT = 6;

/**
 * Add whoever just stopped talking, latest first and each person once: it answers "who was
 * that?", not "who said how much".
 */
export function logStopped(
  log: TalkLogEntry[],
  before: readonly FloorHolder[],
  after: readonly FloorHolder[],
  label: (holder: FloorHolder) => string,
  now: number
): TalkLogEntry[] {
  const stopped = before.filter(
    (holder) => !after.some((other) => other.membershipId === holder.membershipId)
  );
  if (stopped.length === 0) return log;
  const entries = stopped.map((holder) => ({
    membershipId: holder.membershipId,
    label: label(holder),
    endedAt: now
  }));
  const others = log.filter(
    (entry) => !stopped.some((holder) => holder.membershipId === entry.membershipId)
  );
  return [...entries, ...others].slice(0, KEPT);
}
