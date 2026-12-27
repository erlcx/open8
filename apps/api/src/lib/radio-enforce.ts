import { eq } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { MAX_LISTENED_CHANNELS, type RadioParticipant } from "@open8/types";
import type { FastifyBaseLogger } from "fastify";
import type { ParticipantInfo } from "livekit-server-sdk";

import { findCommunity } from "./access";
import { livekitConfigured } from "./env";
import {
  channelIdFromRoom,
  getRoomService,
  isInRoom,
  parseRadioIdentity,
  radioIdentity,
  radioPermission,
  removeFromRoom,
  roomNameForChannel,
  type RadioTokenMetadata
} from "./livekit";
import { loadChannelRules, loadMemberCapability, type AccessRuleLike } from "./radio-access";
import { radioTokensRevokedAt, recordRadioMetadata } from "./radio-metadata";
import {
  broadcastRadioAccessChanged,
  isRadioConnectionKnown,
  radioChannelsListenedTo,
  radioPresenceSnapshot,
  removeRadioParticipant,
  upsertRadioParticipant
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
    removeRadioParticipant(participant);
  }
}

type Community = typeof schema.community.$inferSelect;

/**
 * Apply the database's answer to one connected person: remove them, or change what
 * they may do in place. Returns their presence record, or null when they had to go.
 *
 * A token only gets someone through the door. It can be older than a ban or a mute,
 * and LiveKit hands connected clients refreshed copies without asking us, so everyone
 * who joins is checked here too.
 */
async function enforceParticipant(
  community: Community,
  channel: { id: string; locked: boolean; archivedAt: Date | null } | undefined,
  rules: AccessRuleLike[],
  room: string,
  participant: ParticipantInfo,
  cause: string
): Promise<{ record: RadioParticipant; changed: boolean } | null> {
  const { membershipId, listening } = parseRadioIdentity(participant.identity);
  const channelId = channelIdFromRoom(room)!;
  const metadata = parseMetadata(participant.metadata);
  const [capability, revokedAt] = await Promise.all([
    channel && !channel.archivedAt
      ? loadMemberCapability(community, channel, rules, membershipId)
      : null,
    radioTokensRevokedAt(membershipId, channelId)
  ]);
  const revoked = (metadata.issuedAt ?? 0) <= revokedAt;

  if (!channel || !capability?.canJoin || revoked) {
    await removeFromRoom(room, participant.identity);
    removeRadioParticipant({ membershipId, channelId, listening });
    if (!revoked) {
      await recordRadioMetadata({
        membershipId,
        channelId,
        action: "channel_left",
        metadata: { reason: "access_revoked", cause }
      });
    }
    return null;
  }

  // A connection that only listens never gets to talk, whatever its owner may do here.
  const canSpeak = capability.canSpeak && !listening;
  const priority = capability.priority && !listening;
  const { mutedByStaff } = capability;
  const changed =
    participant.permission?.canPublish !== canSpeak ||
    metadata.canSpeak !== canSpeak ||
    metadata.priority !== priority ||
    metadata.mutedByStaff !== mutedByStaff;
  if (changed) {
    // Taking publishing away also ends the live microphone track, mid-sentence.
    await getRoomService().updateParticipant(room, participant.identity, {
      metadata: JSON.stringify({ ...metadata, canSpeak, priority, mutedByStaff }),
      permission: radioPermission(canSpeak)
    });
  }

  const displayName = metadata.displayName ?? participant.name;
  return {
    changed,
    record: {
      membershipId,
      channelId: channel.id,
      listening,
      displayName,
      name: metadata.name ?? displayName,
      callsign: metadata.callsign ?? null,
      avatarUrl: metadata.avatarUrl ?? null,
      department: metadata.department ?? null,
      canSpeak,
      priority,
      mutedByStaff,
      joinedAt: new Date(Number(participant.joinedAt) * 1000).toISOString()
    }
  };
}

function parseMetadata(raw: string): Partial<RadioTokenMetadata> {
  try {
    return JSON.parse(raw) as Partial<RadioTokenMetadata>;
  } catch {
    return {};
  }
}

async function loadChannel(channelId: string) {
  const [channel, rules] = await Promise.all([
    db.query.radioChannels.findFirst({ where: eq(schema.radioChannels.id, channelId) }),
    loadChannelRules(channelId)
  ]);
  return { channel, rules };
}

/** Someone just connected: check them, and put them on the presence list if they may stay. */
export async function admitParticipant(channelId: string, participant: ParticipantInfo) {
  const community = await findCommunity();
  if (!community) return;
  const { channel, rules } = await loadChannel(channelId);
  const room = roomNameForChannel(channelId);
  const kept = await enforceParticipant(community, channel, rules, room, participant, "joined");
  if (!kept) return;
  const { membershipId, listening } = kept.record;
  // Checked when the token was made too, but several made at once don't see each other.
  if (listening && (await countListenedChannels(membershipId, channelId)) >= MAX_LISTENED_CHANNELS) {
    await removeFromRoom(room, participant.identity);
    return;
  }
  upsertRadioParticipant(kept.record, participant.sid);
}

/** How many channels someone listens to, besides this one. */
export async function countListenedChannels(membershipId: string, channelId: string): Promise<number> {
  const others = radioChannelsListenedTo(membershipId).filter((id) => id !== channelId);
  if (others.length < MAX_LISTENED_CHANNELS) return others.length;
  // About to refuse. They may have stopped one a moment ago, so ask LiveKit.
  const connected = await Promise.all(
    others.map((id) => isInRoom(roomNameForChannel(id), radioIdentity(membershipId, true)))
  );
  return connected.filter(Boolean).length;
}

/** Check everyone connected to these rooms, or just one member. */
async function enforceRooms(
  community: Community,
  rooms: string[],
  cause: string,
  log: FastifyBaseLogger,
  membershipId?: string
): Promise<void> {
  await Promise.all(
    rooms.map(async (room) => {
      const channelId = channelIdFromRoom(room);
      if (channelId === null) return;
      // Reads the live roster from LiveKit, not the presence map, which can lag.
      // It answers with an error when nobody is in the room.
      const participants = await getRoomService().listParticipants(room).catch(() => []);
      if (participants.length === 0) return;

      const { channel, rules } = await loadChannel(channelId);
      for (const participant of participants) {
        if (membershipId && parseRadioIdentity(participant.identity).membershipId !== membershipId) {
          continue;
        }
        try {
          const kept = await enforceParticipant(community, channel, rules, room, participant, cause);
          if (kept && (kept.changed || !isRadioConnectionKnown(kept.record))) {
            upsertRadioParticipant(kept.record, participant.sid);
          }
        } catch (err) {
          log.warn({ err, room, membershipId: participant.identity }, "radio: failed to enforce access");
        }
      }
    })
  );
}

/**
 * Check every channel against the database. Needs no event to have reached us, so it
 * also covers a missed webhook and rebuilds presence after a restart.
 */
export async function enforceEveryRoom(
  community: Community,
  cause: string,
  log: FastifyBaseLogger,
  membershipId?: string
): Promise<void> {
  if (!livekitConfigured) return;
  try {
    const rooms = await getRoomService().listRooms();
    await enforceRooms(community, rooms.map((room) => room.name), cause, log, membershipId);
  } catch (err) {
    log.warn({ err, cause }, "radio: couldn't check who is connected");
  }
}

/** After a channel's rules or lock changed, or it was deleted. */
export async function enforceChannelAccess(
  community: Community,
  channelId: string,
  reason: string,
  log: FastifyBaseLogger
): Promise<void> {
  broadcastRadioAccessChanged(reason);
  if (livekitConfigured) {
    await enforceRooms(community, [roomNameForChannel(channelId)], reason, log);
  }
}

/** After members' own access changed. */
export async function enforceRadioAccess(
  community: Community,
  reason: string,
  log: FastifyBaseLogger,
  membershipId?: string
): Promise<void> {
  broadcastRadioAccessChanged(reason);
  await enforceEveryRoom(community, reason, log, membershipId);
}
