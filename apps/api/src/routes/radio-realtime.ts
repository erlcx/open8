import type { FastifyInstance, FastifyRequest } from "fastify";

import { findCommunity, getCommunityAccess } from "../lib/access";
import { renewRequestContext } from "../lib/context";
import { livekitConfigured } from "../lib/env";
import { channelIdFromRoom, getWebhookReceiver, parseRadioIdentity } from "../lib/livekit";
import { loadOpenPanics } from "../lib/panic";
import { radioStaffFlags } from "../lib/radio-access";
import { admitParticipant, enforceEveryRoom } from "../lib/radio-enforce";
import { recordRadioMetadata } from "../lib/radio-metadata";
import {
  radioPresenceSnapshot,
  removeRadioParticipant,
  sendRadioRealtime,
  subscribeRadioRealtime
} from "../lib/radio-realtime";

/** How often everyone connected is checked again, in case a webhook never arrived. */
const RECHECK_MS = 60_000;

export async function registerRadioRealtimeRoutes(app: FastifyInstance) {
  const recheck = setInterval(() => void checkEveryRoom("recheck", app.log), RECHECK_MS);
  app.addHook("onClose", () => clearInterval(recheck));

  // --- Presence WebSocket (gated by radio.access) -------------------------

  app.get(
    "/v1/radio/realtime",
    { websocket: true },
    async (socket, request: FastifyRequest) => {
      const subscribed = await subscribeRadioRealtime(socket, async () => {
        const access = await getCommunityAccess(await renewRequestContext(request));
        const staff = radioStaffFlags(access.subject);
        return staff.hasAccess || staff.isManager || staff.isModerator;
      });
      if (!subscribed) return;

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
      sendRadioRealtime(socket, {
        type: "panics.updated",
        panics: await loadOpenPanics(),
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
  if (radioPresenceSnapshot().length > 0) return;

  const now = Date.now();
  if (now - lastRehydrate < REHYDRATE_COOLDOWN_MS) return;
  lastRehydrate = now;
  await checkEveryRoom("rehydrate", log);
}

async function checkEveryRoom(cause: string, log: FastifyRequest["log"]): Promise<void> {
  try {
    const community = await findCommunity();
    if (community) await enforceEveryRoom(community, cause, log);
  } catch (err) {
    log.warn({ err, cause }, "radio: couldn't check who is connected");
  }
}

/**
 * Translate a verified LiveKit webhook into presence + metadata. Only join/leave are handled here — who is talking
 * comes from LiveKit client events, and no audio is ever seen or stored.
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

  if (event.event === "participant_joined") {
    await admitParticipant(channelId, participant);
    return;
  }

  if (event.event === "participant_left") {
    const { membershipId, listening } = parseRadioIdentity(participant.identity);
    removeRadioParticipant({ membershipId, channelId, listening }, participant.sid);
    await recordRadioMetadata({
      membershipId,
      channelId,
      action: "channel_left",
      metadata: { reason: "disconnect", listening }
    });
  }
}
