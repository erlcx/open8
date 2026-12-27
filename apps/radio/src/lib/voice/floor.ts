import type { RadioTransmitMode } from "@openten8/types";

/** One participant currently keyed up, as announced over the floor data channel. */
export interface FloorHolder {
  membershipId: string;
  displayName: string;
  priority: boolean;
  /** Local receive time (ms); ties on the floor are broken by who keyed up first. */
  at: number;
}

/** This client's own transmit state, as the arbitration sees it. */
export interface LocalFloorState {
  priority: boolean;
  transmitting: boolean;
  /** Local clock reading of our own key-up; only meaningful while transmitting. */
  transmitStartedAt: number;
}

/** How far a non-priority speaker is ducked while a priority speaker transmits. */
export const DUCK_VOLUME = 0.2;

/**
 * Floor arbitration for a radio channel, as pure functions over the set of remote
 * transmitters. It lives apart from the LiveKit engine because it is the subtlest
 * behaviour in Radio and the only part with no I/O: given who is keyed up, decide
 * who wins the floor and what this listener should hear.
 *
 * Two rules, applied everywhere:
 *  - **Priority wins outright.** A priority speaker takes the floor from a
 *    non-priority one and ducks them on an open channel.
 *  - **Between equals, first key-up wins.** Without this, two priority speakers
 *    pressing at the same moment each treat the other as an override and cut each
 *    other off, leaving the net silent — the worst possible outcome for a radio.
 *
 * Every timestamp is this client's own clock (set when the message arrived, or when
 * we keyed up), so ordering never depends on trusting anyone else's clock.
 */

/** Whether a remote transmitter beats the local member for the floor. */
export function outranksLocal(holder: FloorHolder, local: LocalFloorState): boolean {
  if (holder.priority !== local.priority) return holder.priority;
  // Not transmitting means we hold nothing, so anyone keyed up is ahead of us.
  if (!local.transmitting) return true;
  return holder.at < local.transmitStartedAt;
}

/** Remote transmitters that outrank the local member, earliest key-up first. */
export function floorBlockers(
  floor: Iterable<FloorHolder>,
  local: LocalFloorState
): FloorHolder[] {
  return Array.from(floor)
    .filter((holder) => outranksLocal(holder, local))
    .sort((a, b) => a.at - b.at);
}

/**
 * The remote participant who holds the floor: highest priority, then earliest
 * key-up. Null when no remote is transmitting.
 */
export function floorHolder(floor: Iterable<FloorHolder>): FloorHolder | null {
  const holders = Array.from(floor).sort(
    (a, b) => Number(b.priority) - Number(a.priority) || a.at - b.at
  );
  return holders[0] ?? null;
}

/**
 * The receive gain for one remote participant — the half of floor control that
 * doesn't depend on other clients behaving.
 *
 * On a `single` channel only the floor holder is audible; on an `open` channel a
 * priority transmission ducks everyone else. Applied locally per listener, so one
 * voice comes out of the speaker even if a sender ignored the protocol entirely.
 */
export function floorGain(
  membershipId: string,
  floor: ReadonlyMap<string, FloorHolder>,
  local: LocalFloorState,
  mode: RadioTransmitMode
): number {
  if (floor.size === 0) return 1;

  if (mode === "single") {
    // While we hold the floor, nobody else comes through at all.
    if (local.transmitting && floorBlockers(floor.values(), local).length === 0) return 0;
    const holder = floorHolder(floor.values());
    if (!holder) return 1;
    return holder.membershipId === membershipId ? 1 : 0;
  }

  const priorityActive =
    (local.transmitting && local.priority) ||
    Array.from(floor.values()).some((holder) => holder.priority);
  if (!priorityActive) return 1;
  return floor.get(membershipId)?.priority ? 1 : DUCK_VOLUME;
}
