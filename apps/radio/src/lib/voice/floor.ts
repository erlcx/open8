import type { RadioTransmitMode } from "@open8/types";

/** One participant currently keyed up. */
export interface FloorHolder {
  membershipId: string;
  displayName: string;
  priority: boolean;
  /** This client's own clock when it noticed (ms), so nobody else's clock is trusted. */
  at: number;
}

/** This client's own transmit state, as the arbitration sees it. */
export interface LocalFloorState {
  membershipId: string;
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
 *  - **Between equals, first key-up wins.** Two people who key up within
 *    {@link COLLISION_MS} each saw themselves go first, so there the lowest id wins:
 *    the one answer everybody reaches on their own.
 */

/** Longer than a key-up takes to reach everyone, so it covers both sides of a collision. */
const COLLISION_MS = 500;

/** Who holds the floor. Null when nobody is transmitting. */
export function floorHolder(floor: Iterable<FloorHolder>): FloorHolder | null {
  let contenders = Array.from(floor);
  if (contenders.some((holder) => holder.priority)) {
    contenders = contenders.filter((holder) => holder.priority);
  }
  const first = Math.min(...contenders.map((holder) => holder.at));
  return contenders
    .filter((holder) => holder.at - first < COLLISION_MS)
    .reduce<FloorHolder | null>(
      (best, holder) => (best && best.membershipId < holder.membershipId ? best : holder),
      null
    );
}

/** The remote transmitter that keeps the local member off a one-at-a-time channel, if any. */
export function floorBlocker(
  floor: Iterable<FloorHolder>,
  local: LocalFloorState
): FloorHolder | null {
  if (!local.transmitting) {
    // We hold nothing yet, so only priority gets past someone who is already talking.
    const holder = floorHolder(floor);
    return local.priority && !holder?.priority ? null : holder;
  }
  const self = { ...local, displayName: "", at: local.transmitStartedAt };
  const winner = floorHolder([...floor, self]);
  return winner === self ? null : winner;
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
    if (local.transmitting && !floorBlocker(floor.values(), local)) return 0;
    return floorHolder(floor.values())?.membershipId === membershipId ? 1 : 0;
  }

  const priorityActive =
    (local.transmitting && local.priority) ||
    Array.from(floor.values()).some((holder) => holder.priority);
  if (!priorityActive) return 1;
  return floor.get(membershipId)?.priority ? 1 : DUCK_VOLUME;
}

/** How loud the channels someone only listens to are while their own channel is in use. */
export const LISTEN_VOLUME = 0.25;

/**
 * The receive gain for a channel someone listens to beside their own. Their own channel comes
 * first, except over someone calling for help.
 */
export function listenGain(ownChannelInUse: boolean, needsHelp: boolean): number {
  return ownChannelInUse && !needsHelp ? LISTEN_VOLUME : 1;
}
