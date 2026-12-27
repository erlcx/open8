import type { FastifyInstance, FastifyRequest } from "fastify";

import { applyLivePartial, getLiveState } from "../live/store";
import {
  applyErlcEvent,
  eventShape,
  readChatCommand,
  verifyErlcSignature
} from "../providers/erlc-webhook";
import { runErlcCommand } from "../providers/erlc";
import { decryptSecret } from "../lib/crypto";
import {
  gameConnection,
  reportGameEvent,
  type ChatCommand,
  type GameConnectionTarget
} from "../lib/platform-api";

interface WebhookParams {
  connectionId: string;
}

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

/** Deliveries we've already acted on, by signature, until theirs is too old to be accepted. */
const seen = new Map<string, number>();
const REMEMBER_MS = 11 * 60 * 1000;

/** Whether this very delivery came before: a retry, or someone replaying it. */
function isRepeat(signature: string): boolean {
  const now = Date.now();
  for (const [key, at] of seen) {
    if (now - at < REMEMBER_MS) break;
    seen.delete(key);
  }
  const key = signature.toLowerCase();
  if (seen.has(key)) return true;
  seen.set(key, now);
  return false;
}

/** The game takes one command every five seconds, so a reply that can't go out is dropped. */
async function whisper(connection: GameConnectionTarget, name: string, message: string) {
  if (!connection.credentials) return;
  await runErlcCommand(
    decryptSecret(connection.credentials),
    `:pm ${name} ${message.replace(/\s+/g, " ").slice(0, 200)}`
  );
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

        if (isRepeat(signature)) return reply.status(200).send({ ok: true, applied: false });

        const typed = readChatCommand(event);
        // Webhooks enrich a polled snapshot between polls; if none exists yet the
        // event is acknowledged and the poller will pick up full state shortly.
        const current = getLiveState();
        let applied = false;
        if (current && !typed) {
          const partial = applyErlcEvent(current, event);
          if (partial) {
            applyLivePartial(partial);
            applied = true;
          }
        }
        if (!applied && !typed) {
          request.log.info({ shape: eventShape(event) }, "got a game event with nothing to do for");
        }

        const player = typed && current?.players.find(({ robloxId }) => robloxId === typed.robloxId);
        const command: ChatCommand | null = typed && {
          robloxId: typed.robloxId,
          text: typed.text,
          place: player?.location ?? null
        };
        // Acknowledged first: the game gives up on slow answers.
        void reportGameEvent(connection.id, command)
          .then((message) => {
            const name = typed?.name ?? player?.name;
            if (message && name) return whisper(connection, name, message);
          })
          .catch((err: unknown) => request.log.warn({ err }, "couldn't act on a game event"));
        return reply.status(200).send({ ok: true, applied: applied || Boolean(typed) });
      }
    );
  });
}
