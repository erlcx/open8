import type { WebSocket } from "@fastify/websocket";
import type { PanicAlert, RadioParticipant, RadioPresenceEvent } from "@open8/types";

import { createSocketGroup } from "./socket-group";

/**
 * Open8 Radio presence — who is connected where — is IN-MEMORY ONLY (no
 * presence in the DB). It's fed by LiveKit webhooks (participant joined/left) and
 * fanned out over the `@fastify/websocket` route, following the `cad-realtime.ts`
 * pattern. Live speaking state is not here; it comes from LiveKit client events.
 * Someone can be on one channel and listen to others, so there's an entry for every
 * connection: a person, a channel, and whether they only listen to it.
 */

const subscribers = createSocketGroup("Radio access required");

interface Connection {
  participant: RadioParticipant;
  /** LiveKit's own id for this connection, which a second one of theirs doesn't share. */
  sid: string;
}
const presence = new Map<string, Connection>();

type ConnectionRef = Pick<RadioParticipant, "membershipId" | "channelId" | "listening">;

const keyOf = ({ membershipId, channelId, listening }: ConnectionRef) =>
  `${channelId}/${membershipId}/${listening ? "listening" : "on"}`;

export const subscribeRadioRealtime = subscribers.add;
export const recheckRadioSubscribers = subscribers.recheck;

export function sendRadioRealtime(socket: WebSocket, event: RadioPresenceEvent) {
  if (socket.readyState !== socket.OPEN) {
    return;
  }
  socket.send(JSON.stringify(event));
}

export function broadcastRadioRealtime(event: RadioPresenceEvent) {
  for (const socket of subscribers.sockets()) {
    sendRadioRealtime(socket, event);
  }
}

let lastPanics = "[]";

/** Tell the radio who is calling for help, whenever that changed. */
export function broadcastPanics(panics: PanicAlert[]) {
  const current = JSON.stringify(panics);
  if (current === lastPanics) return;
  lastPanics = current;
  broadcastRadioRealtime({ type: "panics.updated", panics, sentAt: new Date().toISOString() });
}

/** Everyone currently connected (seeds a newly-connected client). */
export function radioPresenceSnapshot(): RadioParticipant[] {
  return Array.from(presence.values(), ({ participant }) => participant);
}

/**
 * Upsert a participant into the presence map and broadcast it. Used on
 * participant_joined and whenever a participant's state changes (e.g. staff mute),
 * since `presence.participant_joined` acts as an upsert on the client.
 */
export function upsertRadioParticipant(participant: RadioParticipant, sid: string) {
  presence.set(keyOf(participant), { participant, sid });

  broadcastRadioRealtime({
    type: "presence.participant_joined",
    participant,
    sentAt: new Date().toISOString()
  });
}

export function isRadioConnectionKnown(connection: ConnectionRef): boolean {
  return presence.has(keyOf(connection));
}

/** The channel someone is on, not one they only listen to. The latest, with two devices. */
export function radioChannelOf(membershipId: string): string | null {
  return (
    radioPresenceSnapshot()
      .filter((entry) => entry.membershipId === membershipId && !entry.listening)
      .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))[0]?.channelId ?? null
  );
}

/** The channels someone only listens to. */
export function radioChannelsListenedTo(membershipId: string): string[] {
  return radioPresenceSnapshot()
    .filter((entry) => entry.membershipId === membershipId && entry.listening)
    .map((entry) => entry.channelId);
}

/**
 * Remove a connection (on participant_left / disconnect) and broadcast the delta. With a
 * `sid`, only if it's still that one: joining twice replaces the first connection, and the
 * news that the first one ended can come last.
 */
export function removeRadioParticipant(connection: ConnectionRef, sid?: string) {
  const known = presence.get(keyOf(connection));
  if (!known || (sid !== undefined && known.sid !== sid)) {
    return;
  }

  presence.delete(keyOf(connection));

  broadcastRadioRealtime({
    type: "presence.participant_left",
    membershipId: connection.membershipId,
    channelId: connection.channelId,
    listening: connection.listening,
    sentAt: new Date().toISOString()
  });
}

/**
 * Tell subscribed clients that access rules / permissions / channels changed and
 * they should re-resolve. Emitted alongside any server-side disconnect of members
 * who lost access to a channel (mirrors CAD's `access.changed`).
 */
export function broadcastRadioAccessChanged(reason: string) {
  broadcastRadioRealtime({
    type: "access.changed",
    reason,
    sentAt: new Date().toISOString()
  });
}
