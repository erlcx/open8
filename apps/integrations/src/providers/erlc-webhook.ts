import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import type { IncomingCall, LiveServerState } from "@open8/types";

import { asArray, asNumber, asRecord, asString, callExternalId, splitNameId } from "./normalize";

/**
 * PRC's published Ed25519 public key (SPKI, base64) used to sign Event Webhooks.
 * Every delivery is signed by PRC's global key — it says nothing about which server sent it.
 */
const PRC_PUBLIC_KEY_SPKI_B64 = "MCowBQYDK2VwAyEAjSICb9pp0kHizGQtdG8ySWsDChfGqi+gyFCttigBNOA=";

const prcPublicKey = createPublicKey({
  key: Buffer.from(PRC_PUBLIC_KEY_SPKI_B64, "base64"),
  format: "der",
  type: "spki"
});

/** Reject deliveries whose signed timestamp is more than this far from now. */
const MAX_SKEW_MS = 5 * 60 * 1000;

/**
 * Verify a PRC Event Webhook signature. The signed message is
 * `timestamp + rawBody` over the **raw bytes** (do not re-serialize the JSON).
 * Returns false on a bad signature or a stale/future timestamp.
 */
export function verifyErlcSignature(
  timestamp: string,
  rawBody: Buffer,
  signatureHex: string
): boolean {
  // Buffer.from(…, "hex") stops at the first character that isn't hex, so without the check
  // one signature could be written in many ways and a replay wouldn't be recognized.
  if (!timestamp || !/^[0-9a-f]{128}$/i.test(signatureHex)) {
    return false;
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) {
    return false;
  }
  // PRC timestamps are Unix seconds.
  if (Math.abs(Date.now() - ts * 1000) > MAX_SKEW_MS) {
    return false;
  }

  const message = Buffer.concat([Buffer.from(timestamp, "utf8"), rawBody]);
  return cryptoVerify(null, message, prcPublicKey, Buffer.from(signatureHex, "hex"));
}

function parseIncomingCall(event: Record<string, unknown>): IncomingCall | null {
  const callNumberRaw = event.CallNumber ?? event.callNumber ?? event.Number;
  const startedRaw = event.StartedAt ?? event.startedAt;
  // Without both, the call can't be matched to the same one in the next poll, which
  // brings it a few seconds later anyway.
  if (!callNumberRaw || !startedRaw) {
    return null;
  }
  const callNumber = asNumber(callNumberRaw);
  const caller = event.Caller ?? event.caller;
  const position = asArray(event.Position ?? event.position);
  return {
    externalId: callExternalId(callNumber, startedRaw),
    callNumber,
    callerRobloxId:
      caller === null || caller === undefined ? null : splitNameId(caller).id || String(caller),
    team: asString(event.Team ?? event.team) || null,
    description: asString(event.Description ?? event.description),
    startedAt: new Date(asNumber(startedRaw) * 1000).toISOString(),
    position: position.length >= 2 ? { x: asNumber(position[0]), z: asNumber(position[1]) } : null,
    positionDescriptor:
      asString(event.PositionDescriptor ?? event.positionDescriptor) || null,
    clearedAt: null
  };
}

/** An event's own fields; the payload may sit under `data`. */
function fieldsOf(event: unknown): Record<string, unknown> {
  const body = asRecord(event);
  return { ...asRecord(body.data ?? body.Data), ...body };
}

/** One delivery may hold several events. */
export function eventsIn(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  const list = asArray(asRecord(body).events ?? asRecord(body).Events);
  return list.length > 0 ? list : [body];
}

/**
 * Put a 911 call from a verified event on the live state. The signature doesn't say which
 * server an event is from, so a call only counts if its caller is in this one. Anything
 * skipped here comes with the next poll, a few seconds later.
 *
 * PRC doesn't publish what these events look like. We read them like the calls of its API
 * and leave alone what doesn't fit.
 */
export function applyErlcEvent(
  current: LiveServerState,
  event: unknown
): Partial<LiveServerState> | null {
  const call = parseIncomingCall(fieldsOf(event));
  if (!call || !current.players.some(({ robloxId }) => robloxId === call.callerRobloxId)) return null;
  if (current.incomingCalls.some(({ externalId }) => externalId === call.externalId)) return null;
  return { incomingCalls: [...current.incomingCalls, call] };
}

/** How ER:LC writes a player: "Name:RobloxId". */
const PLAYER = /^[A-Za-z0-9_]{3,20}:\d+$/;

/**
 * A chat message starting with ";" and who typed it. PRC doesn't publish what these
 * deliveries look like, so this goes by the values and not by their names: the message is
 * the text that starts with ";", and a player is always "Name:RobloxId".
 *
 * People choose what they type, and the event may repeat it in pieces. So a player named in
 * the message is never who typed it, and with two candidates left it's nobody.
 */
export function readChatCommand(
  rawEvent: unknown
): { robloxId: string; name: string | null; text: string } | null {
  let text: string | null = null;
  const players: { name: string; id: string }[] = [];
  const ids = new Set<string>();

  const visit = (value: unknown, key: string, depth: number) => {
    if (depth > 6) return;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.startsWith(";")) text ??= trimmed;
      else if (PLAYER.test(trimmed)) players.push(splitNameId(trimmed));
    }
    if (/^(player|user|roblox|sender)_?(id)?$/i.test(key) && /^\d+$/.test(String(value))) {
      ids.add(String(value));
    }
    if (value && typeof value === "object") {
      for (const [name, child] of Object.entries(value)) visit(child, name, depth + 1);
    }
  };
  visit(rawEvent, "", 0);
  if (text === null) return null;

  const message: string = text;
  const typers = players.filter(({ name, id }) => !message.includes(`${name}:${id}`));
  for (const { id } of typers) ids.add(id);
  const [robloxId] = ids;
  if (ids.size !== 1) return null;
  return { robloxId, name: typers[0]?.name ?? null, text: message.slice(0, 500) };
}

/** The names of an event's fields without what's in them, to log one we couldn't read. */
export function eventShape(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.slice(0, 1).map((entry) => eventShape(entry, depth + 1));
  if (value && typeof value === "object") {
    if (depth > 6) return "object";
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, eventShape(child, depth + 1)])
    );
  }
  return typeof value;
}
