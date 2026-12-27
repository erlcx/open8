import type { FastifyInstance, FastifyRequest } from "fastify";
import { isNull } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import type { RadioParticipant } from "@openten8/types";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { livekitConfigured } from "../lib/env";
import {
  channelIdFromRoom,
  getRoomService,
  getWebhookReceiver,
  roomNameForChannel
} from "../lib/livekit";
import { radioStaffFlags } from "../lib/radio-access";
import { recordRadioMetadata } from "../lib/radio-metadata";
import {
  radioPresenceSnapshot,
  removeRadioParticipant,
  sendRadioRealtime,
  subscribeRadioRealtime,
  upsertRadioParticipant
} from "../lib/radio-realtime";

export async function registerRadioRealtimeRoutes(app: FastifyInstance) {
  // --- Presence WebSocket (gated by radio.access) -------------------------

  app.get(
    "/v1/radio/realtime",
    { websocket: true },
    async (socket, request: FastifyRequest) => {
      try {
        const context = await requireRequestContext(request);
        const access = await getCommunityAccess(context);
        const staff = radioStaffFlags(access.subject);
        if (!staff.hasAccess && !staff.isManager && !staff.isModerator) {
          socket.close(1008, "Radio access required");
          return;
        }
      } catch (err) {
        request.log.warn({ err }, "Radio realtime access check failed");
        socket.close(1008, "Radio access required");
        return;
      }

      const unsubscribe = subscribeRadioRealtime(socket);
      socket.on("close", unsubscribe);

      // Presence is in-memory, so an API restart loses it while LiveKit is still
      // holding the real roster — every channel would render as empty to everyone
      // until each person happened to rejoin. Rebuild from the media server, which
      // is authoritative, before seeding this client.
      await rehydratePresence(request.log);

      // Seed the newly-connected client with the current presence map.
      sendRadioRealtime(socket, {
        type: "presence.snapshot",
        participants: radioPresenceSnapshot(),
        sentAt: new Date().toISOString()
      });
    }
  );

  // --- LiveKit webhook (signature-verified) -------------------------------

  // Encapsulated scope so the raw-body parser stays local: signature verification
  // must see the exact bytes LiveKit signed.
  await app.register(async (webhook) => {
    webhook.addContentTypeParser(
      "application/webhook+json",
      { parseAs: "string" },
      (_request, body, done) => done(null, body as string)
    );
    // LiveKit posts application/webhook+json, but tolerate plain json too.
    webhook.addContentTypeParser(
      "application/json",
      { parseAs: "string" },
      (_request, body, done) => done(null, body as string)
    );

    webhook.post("/v1/radio/webhook", async (request, reply) => {
      if (!livekitConfigured) {
        return reply.status(503).send({ error: "radio_not_configured" });
      }

      let event;
      try {
        event = await getWebhookReceiver().receive(
          request.body as string,
          request.headers.authorization
        );
      } catch (err) {
        request.log.warn({ err }, "radio webhook: signature verification failed");
        return reply.status(403).send({ error: "invalid_signature" });
      }

      try {
        await handleWebhookEvent(event);
      } catch (err) {
        request.log.error({ err, event: event.event }, "radio webhook: handler failed");
      }

      return reply.status(200).send({ received: true });
    });
  });
}

/**
 * Cooldown so a run of socket connects while nobody is on the radio doesn't hit
 * LiveKit once per channel per connection.
 */
const REHYDRATE_COOLDOWN_MS = 30_000;
let lastRehydrate = 0;

/**
 * Rebuild the presence map from LiveKit's live rooms. Only runs when we hold nothing:
 * the webhook feed is the steady-state source, and this is purely the cold-start path
 * after a restart or a missed webhook.
 */
async function rehydratePresence(log: FastifyRequest["log"]): Promise<void> {
  if (!livekitConfigured) return;
  if (radioPresenceSnapshot().length > 0) return;

  const now = Date.now();
  if (now - lastRehydrate < REHYDRATE_COOLDOWN_MS) return;
  lastRehydrate = now;

  try {
    const channels = await db
      .select({ id: schema.radioChannels.id })
      .from(schema.radioChannels)
      .where(isNull(schema.radioChannels.archivedAt));

    const service = getRoomService();
    await Promise.all(
      channels.map(async (channel) => {
        let participants;
        try {
          participants = await service.listParticipants(roomNameForChannel(channel.id));
        } catch {
          // No active room session for this channel — nothing to restore.
          return;
        }
        for (const participant of participants) {
          const meta = parseParticipantMetadata(participant.metadata);
          // Everything the presence map needs was stamped into the token at join,
          // so this needs no extra database lookups per person.
          const displayName = meta.displayName ?? participant.name ?? "Member";
          upsertRadioParticipant({
            membershipId: meta.membershipId ?? participant.identity,
            channelId: channel.id,
            displayName,
            name: meta.name ?? displayName,
            callsign: meta.callsign ?? null,
            avatarUrl: meta.avatarUrl ?? null,
            departmentLabel: meta.departmentLabel ?? null,
            canSpeak: meta.canSpeak ?? false,
            priority: meta.priority ?? false,
            mutedByStaff: meta.mutedByStaff ?? false,
            // The original join time is gone with the map; the connection is what
            // we can still observe, so date it from here rather than inventing one.
            joinedAt: new Date().toISOString()
          });
        }
      })
    );
  } catch (err) {
    // A failed rebuild degrades to the old behaviour (an empty list), never a 500.
    log.warn({ err }, "radio: presence rehydrate failed");
  }
}

interface ParticipantMetadata {
  membershipId?: string;
  channelId?: string;
  displayName?: string;
  name?: string;
  callsign?: string | null;
  avatarUrl?: string | null;
  departmentLabel?: string | null;
  canSpeak?: boolean;
  priority?: boolean;
  mutedByStaff?: boolean;
}

/**
 * Translate a verified LiveKit webhook into presence + metadata. Participants are
 * identified by the JSON we stamped into the token metadata at join time (never a
 * raw account id). Only join/leave are handled here — transmit start/stop come from
 * LiveKit client events (Phase 3), and no audio is ever seen or stored.
 */
async function handleWebhookEvent(event: Awaited<ReturnType<ReturnType<typeof getWebhookReceiver>["receive"]>>) {
  const room = event.room?.name;
  const participant = event.participant;
  if (!room || !participant) {
    return;
  }
  const channelId = channelIdFromRoom(room);
  if (!channelId) {
    return;
  }

  const meta = parseParticipantMetadata(participant.metadata);
  // Set on every token this API mints, so its absence means a participant of some
  // other kind (an egress or an agent) rather than a member.
  const membershipId = meta.membershipId;
  if (!membershipId) {
    return;
  }

  if (event.event === "participant_joined") {
    const displayName = meta.displayName ?? participant.name ?? "Member";
    const record: RadioParticipant = {
      membershipId,
      channelId,
      displayName,
      name: meta.name ?? displayName,
      callsign: meta.callsign ?? null,
      avatarUrl: meta.avatarUrl ?? null,
      departmentLabel: meta.departmentLabel ?? null,
      canSpeak: meta.canSpeak ?? false,
      priority: meta.priority ?? false,
      mutedByStaff: meta.mutedByStaff ?? false,
      joinedAt: new Date().toISOString()
    };
    upsertRadioParticipant(record);
    return;
  }

  if (event.event === "participant_left") {
    removeRadioParticipant(membershipId, channelId);
    await recordRadioMetadata({
      membershipId,
      channelId,
      action: "channel_left",
      metadata: { reason: "disconnect" }
    });
  }
}

function parseParticipantMetadata(raw: string | undefined): ParticipantMetadata {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as ParticipantMetadata;
  } catch {
    return {};
  }
}
