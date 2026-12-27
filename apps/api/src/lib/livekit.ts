import {
  AccessToken,
  RoomServiceClient,
  ServerError,
  TrackSource,
  WebhookReceiver
} from "livekit-server-sdk";
import type { RadioDepartment } from "@open8/types";

import { env, livekitConfigured } from "./env";

/**
 * Open8 Radio's media layer. The API is the sole source of media access: it
 * permission-checks a join and mints a short-lived LiveKit token whose
 * `canPublish`/`canSubscribe` grants are the speak/join capability. Clients never
 * hold LiveKit credentials beyond their own scoped token, and no audio flows over
 * our own WebSockets. This module wraps the three SDK primitives we use — token
 * minting, the room service client (moderation + occupancy), and the webhook
 * receiver (presence) — behind `livekitConfigured` so the rest of the API can gate
 * cleanly instead of throwing at import time.
 */

/** Stable room name for a channel. The channel id is the room; nothing else is. */
export function roomNameForChannel(channelId: string): string {
  return `radio:${channelId}`;
}

/** Inverse of {@link roomNameForChannel}; returns null for a foreign room name. */
export function channelIdFromRoom(room: string): string | null {
  return room.startsWith("radio:") ? room.slice("radio:".length) : null;
}

function requireConfigured() {
  if (!livekitConfigured) {
    throw new Error("LiveKit is not configured (LIVEKIT_API_KEY + LIVEKIT_API_SECRET)");
  }
}

let roomService: RoomServiceClient | null = null;

/**
 * Lazily-instantiated room service client (moderation, occupancy, room lifecycle).
 * Throws when LiveKit isn't configured, so callers must gate on `livekitConfigured`.
 */
export function getRoomService(): RoomServiceClient {
  requireConfigured();
  if (!roomService) {
    roomService = new RoomServiceClient(env.livekitHostUrl, env.livekitApiKey, env.livekitApiSecret);
  }
  return roomService;
}

/** Take someone off a channel. Fine if they had just left by themselves. */
export async function removeFromRoom(room: string, identity: string): Promise<void> {
  try {
    await getRoomService().removeParticipant(room, identity);
  } catch (err) {
    if (!(err instanceof ServerError && err.status === 404)) throw err;
  }
}

let webhookReceiver: WebhookReceiver | null = null;

/** Lazily-instantiated webhook receiver — verifies LiveKit's signed webhook bodies. */
export function getWebhookReceiver(): WebhookReceiver {
  requireConfigured();
  if (!webhookReceiver) {
    webhookReceiver = new WebhookReceiver(env.livekitApiKey, env.livekitApiSecret);
  }
  return webhookReceiver;
}

/**
 * What API-signed token metadata says about a participant. Everyone in the room can
 * read it and only the API can write it, so clients take priority from here.
 */
export interface RadioTokenMetadata {
  membershipId: string;
  /** When the API minted the token (ms). LiveKit's own refreshed copies keep it. */
  issuedAt: number;
  displayName: string;
  name: string;
  callsign: string | null;
  avatarUrl: string | null;
  department: RadioDepartment | null;
  canSpeak: boolean;
  priority: boolean;
  mutedByStaff: boolean;
}

/** What LiveKit lets someone do on a channel. Speakers also announce their key-ups. */
export function radioPermission(canSpeak: boolean) {
  return {
    canSubscribe: true,
    canPublish: canSpeak,
    canPublishData: canSpeak,
    canPublishSources: [TrackSource.MICROPHONE]
  };
}

export interface MintRadioTokenInput {
  /** Stable participant identity — the membership id. */
  identity: string;
  metadata: RadioTokenMetadata;
  room: string;
  ttlSeconds: number;
}

/**
 * Mint a short-lived LiveKit access token with exactly the join/speak capability the
 * API resolved. It stays usable after access changes, so everyone who joins with one
 * is checked again (`radio-enforce.ts`).
 */
export async function mintRadioToken(input: MintRadioTokenInput): Promise<string> {
  requireConfigured();
  const token = new AccessToken(env.livekitApiKey, env.livekitApiSecret, {
    identity: input.identity,
    name: input.metadata.displayName,
    metadata: JSON.stringify(input.metadata),
    ttl: input.ttlSeconds
  });
  token.addGrant({
    roomJoin: true,
    room: input.room,
    ...radioPermission(input.metadata.canSpeak),
    canUpdateOwnMetadata: false
  });
  return token.toJwt();
}

/**
 * How many other people are in a channel's room, read authoritatively from LiveKit
 * (not the webhook-fed presence map, which can lag). A room that doesn't exist yet
 * has no participants; any transient error is treated as unknown (0) by the caller.
 */
export async function countOtherParticipants(
  channelId: string,
  membershipId: string
): Promise<number> {
  const room = roomNameForChannel(channelId);
  try {
    const participants = await getRoomService().listParticipants(room);
    return participants.filter(({ identity }) => identity !== membershipId).length;
  } catch {
    // LiveKit returns an error for a room with no active session — that's zero.
    return 0;
  }
}

export type LivekitHealth = "ok" | "unreachable" | "not_configured";

/**
 * Health probe for the Radio media server: a lightweight authenticated call
 * (`listRooms`) that proves connectivity + credential validity without ever
 * returning a secret or token. Used by the API `/health` route.
 */
export async function radioLivekitHealth(): Promise<LivekitHealth> {
  if (!livekitConfigured) {
    return "not_configured";
  }
  try {
    await getRoomService().listRooms();
    return "ok";
  } catch {
    return "unreachable";
  }
}
