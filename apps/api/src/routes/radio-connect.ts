import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { hasCommunityPermission } from "@openten8/permissions";

import { getCommunityAccess, loadMembershipSubject } from "../lib/access";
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
  countRoomParticipants,
  getRoomService,
  mintRadioToken,
  roomNameForChannel
} from "../lib/livekit";
import {
  isRadioMuted,
  loadMemberAccessFacts,
  radioStaffFlags,
  resolveChannelCapability,
  type AccessRuleLike
} from "../lib/radio-access";
import { resolveRadioIdentity } from "../lib/radio-identity";
import { recordRadioMetadata } from "../lib/radio-metadata";
import { broadcastRadioAccessChanged, getRadioParticipant, upsertRadioParticipant, removeRadioParticipant } from "../lib/radio-realtime";

/** LiveKit token TTL — short-lived; the client refreshes it to stay connected. */
const RADIO_TOKEN_TTL_SECONDS = 300;

interface ChannelParams {
  channelId: string;
}
interface MemberParams {
  membershipId: string;
}

export async function registerRadioConnectRoutes(app: FastifyInstance) {
  // --- Join (token mint) — the ONLY gate to media -------------------------

  app.post(
    "/v1/radio/channels/:channelId/join",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => {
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
      const [rules, facts, mutedByStaff] = await Promise.all([
        loadChannelRules(channel.id),
        loadMemberAccessFacts(access.membership.id),
        isRadioMuted(access.membership.id)
      ]);
      // The staff mute is applied here, at the mint, so it survives rejoining and
      // channel-hopping instead of evaporating with the old media session.
      const capability = resolveChannelCapability(channel, rules, facts, staff, { mutedByStaff });

      if (!capability.canJoin) {
        // Metadata: a rejected connection is operational history too.
        await recordRadioMetadata({
          membershipId: access.membership.id,
          channelId: channel.id,
          action: "connection_failed",
          metadata: { reason: capability.lockedOut ? "channel_locked" : "no_permission" }
        });
        if (capability.lockedOut) {
          throw blocked("This channel is locked.");
        }
        throw forbidden("You don't have access to this channel.");
      }

      // User limit is a soft cap on join; staff (manage/moderate) bypass it so they
      // can always enter to moderate. Occupancy is read authoritatively from LiveKit.
      if (channel.userLimit != null && !staff.isManager && !staff.isModerator) {
        const occupancy = await countRoomParticipants(channel.id);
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
      // Stamped into the LiveKit token so the presence map (fed by webhooks) has the
      // full display identity without a second lookup — still no raw account ids.
      const metadata = JSON.stringify({
        membershipId: access.membership.id,
        channelId: channel.id,
        displayName: identity.displayName,
        name: identity.name,
        callsign: identity.callsign,
        avatarUrl: identity.avatarUrl,
        departmentLabel: identity.departmentLabel,
        canSpeak: capability.canSpeak,
        priority: capability.priority,
        mutedByStaff: capability.mutedByStaff
      });

      const token = await mintRadioToken({
        identity: access.membership.id,
        name: identity.displayName,
        metadata,
        room: roomNameForChannel(channel.id),
        canSubscribe: capability.canJoin,
        canPublish: capability.canSpeak,
        ttlSeconds: RADIO_TOKEN_TTL_SECONDS
      });

      await recordRadioMetadata({
        membershipId: access.membership.id,
        channelId: channel.id,
        action: "channel_joined",
        metadata: { canSpeak: capability.canSpeak }
      });

      return {
        token,
        url: env.livekitWsUrl,
        room: roomNameForChannel(channel.id),
        identity: {
          membershipId: access.membership.id,
          displayName: identity.displayName,
          name: identity.name,
          callsign: identity.callsign,
          avatarUrl: identity.avatarUrl,
          departmentLabel: identity.departmentLabel
        },
        channel: {
          id: channel.id,
          slug: channel.slug,
          name: channel.name,
          transmitMode: channel.transmitMode
        },
        capability,
        expiresInSeconds: RADIO_TOKEN_TTL_SECONDS
      };
    }
  );

  // --- Moderation (radio.members.moderate) --------------------------------

  // Move a connected member to another channel (re-resolving their access there).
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
      // The target member must actually be allowed in the destination channel.
      const targetSubject = await loadTargetSubject(access.community, membershipId);
      const rules = await loadChannelRules(toChannel.id);
      const facts = await loadMemberAccessFacts(membershipId);
      const capability = resolveChannelCapability(
        toChannel,
        rules,
        facts,
        radioStaffFlags(targetSubject)
      );
      if (!capability.canJoin) {
        throw blocked("That member can't join the destination channel.");
      }

      if (!livekitConfigured) {
        throw serviceUnavailable("Radio voice isn't available right now.");
      }
      try {
        await getRoomService().moveParticipant(
          roomNameForChannel(fromChannel.id),
          membershipId,
          roomNameForChannel(toChannel.id)
        );
      } catch (err) {
        request.log.warn({ err }, "radio: moveParticipant failed");
        throw blocked("That member isn't connected to the source channel.");
      }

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
      await recordRadioMetadata({
        membershipId,
        channelId: toChannel.id,
        action: "channel_joined",
        metadata: { movedBy: context.account.id, fromChannelId: fromChannel.id }
      });
      // Nudge clients (incl. the moved member) to re-resolve + refresh their token.
      broadcastRadioAccessChanged("member.moved");
      return { moved: true };
    }
  );

  // Server-side mute/unmute a member on Radio (a moderation state, not a device mute).
  //
  // The mute is a persisted row, not a muted live track: it's applied at the token mint
  // (`resolveChannelCapability`), so a muted member stays muted across a rejoin, a
  // reconnect, and a channel hop. Muting someone who happens to be connected also cuts
  // their live tracks immediately so it takes effect mid-sentence rather than at their
  // next join; being offline is fine and still records the mute.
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

      // A channel is optional context: it scopes the live-track cut and the audit entry.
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

      // Apply it to the live session too, when there is one. A member who isn't
      // connected is not an error — the mute is already recorded.
      const presence = getRadioParticipant(membershipId);
      const liveChannelId = channel?.id ?? presence?.channelId ?? null;
      if (livekitConfigured && liveChannelId) {
        try {
          const room = roomNameForChannel(liveChannelId);
          const service = getRoomService();
          const participant = await service.getParticipant(room, membershipId);
          for (const track of participant.tracks) {
            await service.mutePublishedTrack(room, membershipId, track.sid, muted);
          }
        } catch (err) {
          request.log.debug({ err }, "radio: live mute skipped (member not connected)");
        }
      }

      // Reflect it in presence so every client shows it without a refetch, and nudge
      // the member's own client to re-mint — that's what actually restores their mic.
      if (presence) {
        upsertRadioParticipant({
          ...presence,
          mutedByStaff: muted,
          canSpeak: muted ? false : presence.canSpeak
        });
      }
      broadcastRadioAccessChanged(muted ? "member.muted" : "member.unmuted");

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

  // Disconnect a member from a channel entirely.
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
      const room = roomNameForChannel(channel.id);
      try {
        await getRoomService().removeParticipant(room, membershipId);
      } catch (err) {
        request.log.warn({ err }, "radio: removeParticipant failed");
        throw blocked("That member isn't connected to that channel.");
      }

      removeRadioParticipant(membershipId, channel.id);
      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.member_disconnected",
        objectType: "radio_channel",
        objectId: channel.id,
        metadata: { membershipId }
      });
      await recordRadioMetadata({
        membershipId,
        channelId: channel.id,
        action: "channel_left",
        metadata: { reason: "staff_disconnect", by: context.account.id }
      });
      return { disconnected: true };
    }
  );
}

// --- shared helpers --------------------------------------------------------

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

/** Build the target member's permission subject (moderation acts on other members). */
async function loadTargetSubject(
  community: typeof schema.community.$inferSelect,
  membershipId: string
) {
  const subject = await loadMembershipSubject(community, membershipId);
  if (!subject) {
    throw notFound("Member was not found");
  }
  return subject;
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

async function loadChannelRules(channelId: string): Promise<AccessRuleLike[]> {
  return db
    .select()
    .from(schema.radioChannelAccess)
    .where(eq(schema.radioChannelAccess.channelId, channelId));
}
