import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { createLimiter } from "@open8/service-config/server";

import { applyLivePartial, getLiveState, isPlayerInServer } from "../live/store";
import {
  applyErlcEvent,
  eventShape,
  eventsIn,
  readChatCommand,
  verifyErlcSignature
} from "../providers/erlc-webhook";
import { runErlcCommand } from "../providers/erlc";
import { decryptSecret } from "../lib/crypto";
import {
  gameConnection,
  reportGameEvent,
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
const mayWhisper = createLimiter(5_000, 1);

/** Words `:pm` takes for several players at once. "all" is also somebody's Roblox name. */
const GROUPS = new Set(["all", "everyone", "others", "admins", "mods", "moderators", "staff"]);

async function whisper(connection: GameConnectionTarget, name: string, message: string) {
  if (!connection.credentials) return;
  // The name goes into a command, so it has to be exactly one player's.
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name) || GROUPS.has(name.toLowerCase())) return;
  if (!mayWhisper(connection.id)) return;
  await runErlcCommand(
    decryptSecret(connection.credentials),
    `:pm ${name} ${message.replace(/\s+/g, " ").slice(0, 200)}`
  );
}

/** Do what a verified event asks for, after the game got its answer. */
async function handleEvent(connection: GameConnectionTarget, event: unknown, log: FastifyBaseLogger) {
  const typed = readChatCommand(event);
  if (!typed) {
    const current = getLiveState();
    const partial = current && applyErlcEvent(current, event);
    if (partial) applyLivePartial(partial);
    else log.info({ shape: eventShape(event) }, "got a game event with nothing to do for");
    await reportGameEvent(connection.id, null);
    return;
  }

  if (!(await isPlayerInServer(typed.robloxId))) {
    log.warn({ robloxId: typed.robloxId }, "ignored a command from someone who isn't in this server");
    await reportGameEvent(connection.id, null);
    return;
  }
  const player = getLiveState()?.players.find(({ robloxId }) => robloxId === typed.robloxId);
  const message = await reportGameEvent(connection.id, {
    robloxId: typed.robloxId,
    text: typed.text,
    place: player?.location ?? null
  });
  const name = player?.name || typed.name;
  if (message && name) await whisper(connection, name, message);
}

/**
 * ER:LC Event Webhook receiver. PRC signs every delivery with its global Ed25519
 * key, so verification needs the raw bytes (not re-serialized JSON) — hence an
 * encapsulated scope with a buffer body parser. We return 2xx only after it verifies,
 * then act on it.
 *
 * The signature proves PRC sent the event, not which game server it is about. The URL
 * carries the connection's id, but someone who has seen it could aim their own server at
 * it, so an event also only counts for players who are in ours.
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
          return reply.status(202).send({ ok: true });
        }

        let event: unknown;
        try {
          event = JSON.parse(rawBody.toString("utf8"));
        } catch {
          return reply
            .status(400)
            .send({ error: { code: "validation_error", message: "Body is not JSON" } });
        }

        if (isRepeat(signature)) return reply.status(200).send({ ok: true });

        // Acknowledged first: the game gives up on slow answers.
        for (const entry of eventsIn(event)) {
          handleEvent(connection, entry, request.log).catch((err: unknown) =>
            request.log.warn({ err }, "couldn't act on a game event")
          );
        }
        return reply.status(200).send({ ok: true });
      }
    );
  });
}
