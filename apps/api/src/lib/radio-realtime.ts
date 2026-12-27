import type { WebSocket } from "@fastify/websocket";
import type { PanicAlert, RadioParticipant, RadioPresenceEvent } from "@open8/types";

import { createSocketGroup } from "./socket-group";

/**
 * Open8 Radio presence — who is connected where — is IN-MEMORY ONLY (no
 * presence in the DB). It's fed by LiveKit webhooks (participant joined/left) and
 * fanned out over the `@fastify/websocket` route, following the `cad-realtime.ts`
 * pattern. Live speaking state is not here; it comes from LiveKit client events.
 * A member is in at most one channel at a time, so the map is keyed by membership id.
 */

const subscribers = createSocketGroup("Radio access required");
const presence = new Map<string, RadioParticipant>();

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
  return Array.from(presence.values());
}

/**
 * Upsert a participant into the presence map and broadcast it. Used on
 * participant_joined and whenever a participant's state changes (e.g. staff mute),
 * since `presence.participant_joined` acts as an upsert on the client.
 */
export function upsertRadioParticipant(participant: RadioParticipant) {
  presence.set(participant.membershipId, participant);

  broadcastRadioRealtime({
    type: "presence.participant_joined",
    participant,
    sentAt: new Date().toISOString()
  });
}

/** Read a participant currently in the map (e.g. to flip a mute flag then re-upsert). */
export function getRadioParticipant(membershipId: string): RadioParticipant | undefined {
  return presence.get(membershipId);
}

/**
 * Remove a participant (on participant_left / disconnect) and broadcast the delta.
 * A stale left-event for a channel the member already moved on from is ignored so a
 * later join isn't clobbered.
 */
export function removeRadioParticipant(membershipId: string, channelId: string) {
  if (presence.get(membershipId)?.channelId !== channelId) {
    return;
  }

  presence.delete(membershipId);

  broadcastRadioRealtime({
    type: "presence.participant_left",
    membershipId,
    channelId,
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
