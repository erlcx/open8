import type { FastifyInstance, FastifyRequest } from "fastify";

import { applyLivePartial, getLiveState } from "../live/store";
import { applyErlcEvent, verifyErlcSignature } from "../providers/erlc-webhook";
import { gameConnection } from "../lib/platform-api";

interface WebhookParams {
  connectionId: string;
}

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

/**
 * ER:LC Event Webhook receiver. PRC signs every delivery with its global Ed25519
 * key, so verification needs the raw bytes (not re-serialized JSON) — hence an
 * encapsulated scope with a buffer body parser. We return 2xx only after it verifies,
 * then apply CAD-relevant events onto the live snapshot.
 *
 * The signature proves PRC sent the event, not which game server it is about, so the
 * URL carries the connection's id: another server's owner can't aim theirs at this one.
 */
export async function registerWebhookRoutes(app: FastifyInstance) {
  await app.register(async (webhook) => {
    webhook.addContentTypeParser(
      "application/json",
      { parseAs: "buffer" },
      (_request, body, done) => done(null, body)
    );

    webhook.post(
      "/v1/webhooks/erlc/:connectionId",
      async (request: FastifyRequest<{ Params: WebhookParams }>, reply) => {
        const rawBody = request.body;
        const signature = headerValue(request.headers["x-signature-ed25519"]);
        const timestamp = headerValue(request.headers["x-signature-timestamp"]);

        if (!Buffer.isBuffer(rawBody) || !verifyErlcSignature(timestamp, rawBody, signature)) {
          return reply
            .status(401)
            .send({ error: { code: "unauthorized", message: "Invalid webhook signature" } });
        }

        const connection = await gameConnection();
        if (connection?.id !== request.params.connectionId) {
          // Valid signature but not our game server: ack so PRC stops retrying.
          return reply.status(202).send({ ok: true, applied: false });
        }

        let event: unknown;
        try {
          event = JSON.parse(rawBody.toString("utf8"));
        } catch {
          return reply
            .status(400)
            .send({ error: { code: "validation_error", message: "Body is not JSON" } });
        }

        // Webhooks enrich a polled snapshot between polls; if none exists yet the
        // event is acknowledged and the poller will pick up full state shortly.
        const current = getLiveState();
        let applied = false;
        if (current) {
          const partial = applyErlcEvent(current, event);
          if (partial) {
            applyLivePartial(partial);
            applied = true;
          }
        }
        return reply.status(200).send({ ok: true, applied });
      }
    );
  });
}
