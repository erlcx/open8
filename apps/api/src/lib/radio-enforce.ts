import { eq, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import type { FastifyBaseLogger } from "fastify";

import { loadMembershipSubject } from "./access";
import { livekitConfigured } from "./env";
import { channelIdFromRoom, getRoomService, roomNameForChannel } from "./livekit";
import {
  loadMemberAccessFacts,
  radioStaffFlags,
  resolveChannelCapability
} from "./radio-access";
import { recordRadioMetadata } from "./radio-metadata";
import {
  broadcastRadioAccessChanged,
  radioPresenceSnapshot,
  removeRadioParticipant
} from "./radio-realtime";

/** Hang up every channel. For when the community turns Radio off. */
export async function disconnectEveryone(log: FastifyBaseLogger): Promise<void> {
  if (!livekitConfigured) {
    return;
  }

  const service = getRoomService();
  try {
    const rooms = await service.listRooms();
    await Promise.all(
      rooms
        .filter((room) => channelIdFromRoom(room.name) !== null)
        .map((room) => service.deleteRoom(room.name))
    );
  } catch (err) {
    // Radio is off either way: nobody can join, and open clients leave on their own.
    log.warn({ err }, "radio: failed to close every room");
  }

  for (const participant of radioPresenceSnapshot()) {
    removeRadioParticipant(participant.membershipId, participant.channelId);
  }
}

/**
 * Enforce access after a change that can strip join rights on a channel (access
 * rules edited, channel locked or deleted). Broadcasts `access.changed` so clients
 * re-resolve, then re-checks every LiveKit participant currently in that channel's
 * room and server-side-disconnects anyone who can no longer join — the token mint
 * is the gate on the way in, this is the gate on the way out.
 *
 * Reads the live roster from LiveKit (authoritative), not the webhook-fed presence
 * map, so it works even before a webhook round-trip. When `channelDeleted` is true
 * the channel is gone and everyone is removed. LiveKit being unconfigured/unreachable
 * degrades to a no-op after the broadcast (documented Radio blocker).
 */
export async function enforceChannelAccess(
  community: typeof schema.community.$inferSelect,
  channelId: string,
  reason: string,
  options: { channelDeleted?: boolean; log?: FastifyBaseLogger } = {}
): Promise<void> {
  broadcastRadioAccessChanged(reason);

  if (!livekitConfigured) {
    return;
  }

  const room = roomNameForChannel(channelId);
  const service = getRoomService();

  let participants: Awaited<ReturnType<typeof service.listParticipants>>;
  try {
    participants = await service.listParticipants(room);
  } catch {
    // No active room session ⇒ nobody to enforce against.
    return;
  }

  // The channel may have been deleted; load it (+ rules) only when it still exists.
  const channel = options.channelDeleted
    ? null
    : await db.query.radioChannels.findFirst({
        where: eq(schema.radioChannels.id, channelId)
      });
  const rules = channel
    ? await db.query.radioChannelAccess.findMany({
        where: eq(schema.radioChannelAccess.channelId, channelId)
      })
    : [];

  for (const participant of participants) {
    const membershipId = participant.identity;
    let canJoin = false;

    if (channel && !channel.archivedAt) {
      const subject = await loadMembershipSubject(community, membershipId);
      if (subject) {
        const facts = await loadMemberAccessFacts(membershipId);
        canJoin = resolveChannelCapability(channel, rules, facts, radioStaffFlags(subject)).canJoin;
      }
    }

    if (canJoin) {
      continue;
    }

    try {
      await service.removeParticipant(room, membershipId);
    } catch (err) {
      options.log?.warn({ err, room, membershipId }, "radio: failed to disconnect participant");
    }
    removeRadioParticipant(membershipId, channelId);
    await recordRadioMetadata({
      membershipId,
      channelId,
      action: "channel_left",
      metadata: { reason: "access_revoked", cause: reason }
    });
  }
}

/** {@link enforceChannelAccess} for every channel, when members' own access changed. */
export async function enforceRadioAccess(
  community: typeof schema.community.$inferSelect,
  reason: string,
  log: FastifyBaseLogger
): Promise<void> {
  const channels = await db.query.radioChannels.findMany({
    where: isNull(schema.radioChannels.archivedAt),
    columns: { id: true }
  });
  await Promise.all(channels.map(({ id }) => enforceChannelAccess(community, id, reason, { log })));
}
