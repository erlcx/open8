import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import { MAX_LISTENED_CHANNELS } from "@open8/types";

import { getCommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { blocked, forbidden, notFound, serviceUnavailable, validationError } from "../lib/errors";
import {
  isUuid,
  optionalBoolean,
  optionalNullableString,
  parseObject,
  requireUuid
} from "../lib/parse";
import { env, livekitConfigured } from "../lib/env";
import {
  countOtherParticipants,
  isInRoom,
  mintRadioToken,
  radioIdentity,
  removeFromRoom,
  roomNameForChannel
} from "../lib/livekit";
import {
  isRadioMuted,
  loadChannelRules,
  loadMemberAccessFacts,
  loadMemberCapability,
  radioStaffFlags,
  resolveChannelCapability
} from "../lib/radio-access";
import { hasOpenPanic } from "../lib/panic";
import { enforceRadioAccess } from "../lib/radio-enforce";
import { resolveRadioIdentity } from "../lib/radio-identity";
import { recordRadioMetadata, revokeRadioTokens } from "../lib/radio-metadata";
import {
  broadcastRadioRealtime,
  radioChannelOf,
  radioChannelsListenedTo,
  removeRadioParticipant
} from "../lib/radio-realtime";

/** LiveKit token TTL. Only for joining: LiveKit refreshes it for connected clients. */
const RADIO_TOKEN_TTL_SECONDS = 300;

interface ChannelParams {
  channelId: string;
}
interface MemberParams {
  membershipId: string;
}

export async function registerRadioConnectRoutes(app: FastifyInstance) {
  // --- Join (token mint) --------------------------------------------------

  app.post(
    "/v1/radio/channels/:channelId/join",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => admit(request, false)
  );

  // Hear a channel beside the one they're on. Whoever may join may listen, but with a
  // token that LiveKit never lets publish.
  app.post(
    "/v1/radio/channels/:channelId/listen",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => admit(request, true)
  );

  // --- Moderation (radio.members.moderate) --------------------------------

  // Move a connected member to another channel (re-resolving their access there).
  // LiveKit can't move people itself outside its cloud: they are taken off this channel,
  // and their own client joins the next one when it hears about the move.
  app.post(
    "/v1/radio/members/:membershipId/move",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const { access, context } = await requireModerate(request);
      const body = parseObject(request.body);
      const fromChannel = await loadLiveChannel(requireUuid(body.fromChannelId, "fromChannelId"));
      const toChannel = await loadLiveChannel(requireUuid(body.toChannelId, "toChannelId"));
      if (fromChannel.id === toChannel.id) {
        throw validationError("The member is already in that channel");
      }

      const membershipId = requireMembershipParam(request);
      const capability = await loadMemberCapability(
        access.community,
        toChannel,
        await loadChannelRules(toChannel.id),
        membershipId
      );
      if (!capability.canJoin) {
        throw blocked("That member can't join the destination channel.");
      }

      if (!livekitConfigured) {
        throw serviceUnavailable("Radio voice isn't available right now.");
      }
      const room = roomNameForChannel(fromChannel.id);
      if (!(await isInRoom(room, radioIdentity(membershipId, false)))) {
        throw blocked("That member isn't connected to the source channel.");
      }
      await revokeRadioTokens(membershipId, fromChannel.id, {
        reason: "staff_move",
        by: context.account.id,
        toChannelId: toChannel.id
      });
      broadcastRadioRealtime({
        type: "member.moved",
        membershipId,
        fromChannelId: fromChannel.id,
        toChannelId: toChannel.id,
        sentAt: new Date().toISOString()
      });
      await removeFromRoom(room, radioIdentity(membershipId, false));
      removeRadioParticipant({ membershipId, channelId: fromChannel.id, listening: false });

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.member_moved",
        objectType: "radio_channel",
        objectId: toChannel.id,
        metadata: {
          membershipId,
          fromChannelId: fromChannel.id,
          toChannelId: toChannel.id
        }
      });
      return { moved: true };
    }
  );

  // Server-side mute/unmute a member on Radio (a moderation state, not a device mute).
  //
  // The mute is a persisted row that `resolveChannelCapability` reads, so a muted member
  // stays muted across a rejoin, a reconnect, and a channel hop. Someone who happens to be
  // connected loses (or gets back) LiveKit's permission to publish on the spot; being
  // offline is fine and still records the mute.
  app.post(
    "/v1/radio/members/:membershipId/mute",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const membershipId = requireMembershipParam(request);
      const body = parseObject(request.body);
      const muted = optionalBoolean(body.muted, "muted") ?? true;
      const reason = optionalNullableString(body.reason, "reason", 200) ?? null;

      // Moderation permission is the whole gate — including on yourself. Someone who
      // can mute the net can also lift a mute from their own callsign; the previous
      // "everyone except you" rule left a moderator stuck with no way back on air.
      if (!hasCommunityPermission(access.subject, "radio.members.moderate")) {
        throw forbidden();
      }
      const isSelf = membershipId === access.membership.id;

      // A channel is optional context for the audit entry.
      const channel =
        body.channelId === undefined || body.channelId === null
          ? null
          : await loadLiveChannel(requireUuid(body.channelId, "channelId"));

      if (muted) {
        await db
          .insert(schema.radioMemberMutes)
          .values({
            membershipId,
            mutedByAccountId: context.account.id,
            reason
          })
          .onConflictDoUpdate({
            target: schema.radioMemberMutes.membershipId,
            set: { mutedByAccountId: context.account.id, reason, createdAt: new Date() }
          });
      } else {
        await db
          .delete(schema.radioMemberMutes)
          .where(eq(schema.radioMemberMutes.membershipId, membershipId));
      }

      const liveChannelId = channel?.id ?? radioChannelOf(membershipId);
      await enforceRadioAccess(
        access.community,
        muted ? "member.muted" : "member.unmuted",
        request.log,
        membershipId
      );

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.member_muted",
        objectType: "radio_member",
        objectId: membershipId,
        metadata: { membershipId, muted, reason, self: isSelf, channelId: liveChannelId }
      });
      return { muted };
    }
  );

  // Disconnect a member from a channel, whether they are on it or only listening. Ends that
  // and every token they hold for it, so only a new join through the API gets them back; it
  // isn't a ban.
  app.post(
    "/v1/radio/members/:membershipId/disconnect",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const { context } = await requireModerate(request);
      const body = parseObject(request.body);
      const channel = await loadLiveChannel(requireUuid(body.channelId, "channelId"));
      const membershipId = requireMembershipParam(request);

      if (!livekitConfigured) {
        throw serviceUnavailable("Radio voice isn't available right now.");
      }
      await revokeRadioTokens(membershipId, channel.id, {
        reason: "staff_disconnect",
        by: context.account.id
      });
      const removed = await Promise.all(
        [false, true].map(async (listening) => {
          const gone = await removeFromRoom(
            roomNameForChannel(channel.id),
            radioIdentity(membershipId, listening)
          );
          removeRadioParticipant({ membershipId, channelId: channel.id, listening });
          return gone;
        })
      );
      if (!removed.includes(true)) {
        throw blocked("That member isn't connected to that channel.");
      }

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.member_disconnected",
        objectType: "radio_channel",
        objectId: channel.id,
        metadata: { membershipId }
      });
      return { disconnected: true };
    }
  );
}

// --- shared helpers --------------------------------------------------------

/** Check a member against a channel and mint the token that connects them to it. */
async function admit(request: FastifyRequest<{ Params: ChannelParams }>, listening: boolean) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  const staff = radioStaffFlags(access.subject);

  if (!staff.hasAccess && !staff.isManager && !staff.isModerator) {
    throw forbidden("Your ranks in this community don't include Radio access.", {
      reason: "product_access"
    });
  }
  if (!livekitConfigured) {
    throw serviceUnavailable("Radio voice isn't available right now.");
  }

  const channel = await loadLiveChannel(request.params.channelId);
  const [rules, facts, mutedByStaff, inPanic] = await Promise.all([
    loadChannelRules(channel.id),
    loadMemberAccessFacts(access.membership.id),
    isRadioMuted(access.membership.id),
    hasOpenPanic(access.membership.id)
  ]);
  // The staff mute is applied here, at the mint, so it survives rejoining and
  // channel-hopping instead of evaporating with the old media session.
  const capability = resolveChannelCapability(channel, rules, facts, staff, {
    mutedByStaff,
    inPanic
  });

  if (!capability.canJoin) {
    // Metadata: a rejected connection is operational history too.
    await recordRadioMetadata({
      membershipId: access.membership.id,
      channelId: channel.id,
      action: "connection_failed",
      metadata: { reason: capability.lockedOut ? "channel_locked" : "no_permission", listening }
    });
    if (capability.lockedOut) {
      throw blocked("This channel is locked.");
    }
    throw forbidden("You don't have access to this channel.");
  }

  if (
    listening &&
    (await countListenedChannels(access.membership.id, channel.id)) >= MAX_LISTENED_CHANNELS
  ) {
    throw blocked(`You can listen to ${MAX_LISTENED_CHANNELS} channels at a time.`);
  }

  // User limit is a soft cap on join; staff (manage/moderate) bypass it so they
  // can always enter to moderate. Occupancy is read authoritatively from LiveKit.
  // Listening doesn't take up a place, so it isn't refused on a full channel either.
  if (!listening && channel.userLimit != null && !staff.isManager && !staff.isModerator) {
    const occupancy = await countOtherParticipants(channel.id, access.membership.id);
    if (occupancy >= channel.userLimit) {
      await recordRadioMetadata({
        membershipId: access.membership.id,
        channelId: channel.id,
        action: "connection_failed",
        metadata: { reason: "channel_full", occupancy, userLimit: channel.userLimit }
      });
      throw blocked("This channel is full.");
    }
  }

  const identity = await resolveRadioIdentity(access.membership.id);
  const canSpeak = capability.canSpeak && !listening;
  const priority = capability.priority && !listening;
  const token = await mintRadioToken({
    listening,
    // Gives the presence map (fed by webhooks) and the other people in the room the
    // full display identity without a second lookup — still no raw account ids.
    metadata: {
      ...identity,
      issuedAt: Date.now(),
      canSpeak,
      priority,
      mutedByStaff: capability.mutedByStaff
    },
    room: roomNameForChannel(channel.id),
    ttlSeconds: RADIO_TOKEN_TTL_SECONDS
  });

  await recordRadioMetadata({
    membershipId: access.membership.id,
    channelId: channel.id,
    action: "channel_joined",
    metadata: { canSpeak, listening }
  });

  return {
    token,
    url: env.livekitWsUrl,
    room: roomNameForChannel(channel.id),
    identity,
    channel: {
      id: channel.id,
      slug: channel.slug,
      name: channel.name,
      transmitMode: channel.transmitMode
    },
    capability: { ...capability, canSpeak, priority },
    expiresInSeconds: RADIO_TOKEN_TTL_SECONDS
  };
}

/** How many channels someone listens to, besides this one. */
async function countListenedChannels(membershipId: string, channelId: string): Promise<number> {
  const others = radioChannelsListenedTo(membershipId).filter((id) => id !== channelId);
  if (others.length < MAX_LISTENED_CHANNELS) return others.length;
  // About to refuse. They may have stopped one a moment ago, so ask LiveKit.
  const connected = await Promise.all(
    others.map((id) => isInRoom(roomNameForChannel(id), radioIdentity(membershipId, true)))
  );
  return connected.filter(Boolean).length;
}

async function requireModerate(request: FastifyRequest) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  if (!hasCommunityPermission(access.subject, "radio.members.moderate")) {
    throw forbidden();
  }
  return { access, context };
}

function requireMembershipParam(request: FastifyRequest<{ Params: MemberParams }>) {
  const { membershipId } = request.params;
  if (!isUuid(membershipId)) {
    throw notFound("Member was not found");
  }
  return membershipId;
}

async function loadLiveChannel(ref: string) {
  const channel = await db.query.radioChannels.findFirst({
    where: isUuid(ref) ? eq(schema.radioChannels.id, ref) : eq(schema.radioChannels.slug, ref)
  });
  if (!channel || channel.archivedAt) {
    throw notFound("Channel was not found");
  }
  return channel;
}
