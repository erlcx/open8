import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import type { IncomingCall, LivePlayer, LiveServerState } from "@open8/types";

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
  if (!timestamp || !signatureHex) {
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

  let signature: Buffer;
  try {
    signature = Buffer.from(signatureHex, "hex");
  } catch {
    return false;
  }
  if (signature.length === 0) {
    return false;
  }

  const message = Buffer.concat([Buffer.from(timestamp, "utf8"), rawBody]);
  try {
    return cryptoVerify(null, message, prcPublicKey, signature);
  } catch {
    return false;
  }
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
    callerRobloxId: caller === null || caller === undefined ? null : String(caller),
    team: asString(event.Team ?? event.team) || null,
    description: asString(event.Description ?? event.description),
    startedAt: new Date(asNumber(startedRaw) * 1000).toISOString(),
    position: position.length >= 2 ? { x: asNumber(position[0]), z: asNumber(position[1]) } : null,
    positionDescriptor:
      asString(event.PositionDescriptor ?? event.positionDescriptor) || null,
    clearedAt: null
  };
}

function parseJoiningPlayer(event: Record<string, unknown>): LivePlayer | null {
  const { name, id } = splitNameId(event.Player ?? event.player ?? event.Joiner ?? event.joiner);
  if (!id) {
    return null;
  }
  // Webhooks don't carry coordinates — location stays null until the next poll.
  return {
    robloxId: id,
    name,
    team: asString(event.Team ?? event.team),
    callsign: null,
    permission: asString(event.Permission ?? event.permission) || "Normal",
    wantedLevel: 0,
    location: null
  };
}

/**
 * Best-effort interpretation of a verified PRC webhook event into a live-state
 * delta. CAD-relevant only: emergency-call created (incoming-911 tray), player
 * join/leave (roster freshness). Non-CAD events (kills, mod calls, command logs,
 * bans) are out of scope for the CAD and return null — they are not surfaced here
 * (a future moderation panel owns that data shape).
 *
 * NOTE: the precise PRC event field names are interpreted defensively and should
 * be confirmed against real deliveries; anything we can't confidently map returns
 * null (the delivery is still acknowledged once its signature verifies).
 */
export function applyErlcEvent(
  current: LiveServerState,
  rawEvent: unknown
): Partial<LiveServerState> | null {
  const event = asRecord(rawEvent);
  const type = asString(event.event ?? event.type ?? event.Event ?? event.Type).toLowerCase();
  // Some providers nest the payload under `data`.
  const payload = asRecord(event.data ?? event.Data);
  const body = Object.keys(payload).length > 0 ? { ...payload, ...event } : event;

  if (type.includes("call") || type.includes("emergency") || type.includes("911")) {
    const call = parseIncomingCall(body);
    if (!call) {
      return null;
    }
    if (current.incomingCalls.some((existing) => existing.externalId === call.externalId)) {
      return null; // a poll already brought it
    }
    return { incomingCalls: [...current.incomingCalls, call] };
  }

  if (type.includes("join")) {
    const player = parseJoiningPlayer(body);
    if (!player) {
      return null;
    }
    if (current.players.some((existing) => existing.robloxId === player.robloxId)) {
      return null;
    }
    return { players: [...current.players, player], online: true };
  }

  if (type.includes("leave") || type.includes("quit") || type.includes("disconnect")) {
    const { id } = splitNameId(body.Player ?? body.player ?? body.Joiner ?? body.joiner);
    if (!id) {
      return null;
    }
    return { players: current.players.filter((existing) => existing.robloxId !== id) };
  }

  return null;
}

/**
 * A chat message starting with ";" and who typed it. PRC doesn't publish what these
 * deliveries look like, so this goes by the values and not by their names: the message is
 * the text that starts with ";", and a player is always "Name:RobloxId".
 */
export function readChatCommand(
  rawEvent: unknown
): { robloxId: string; name: string | null; text: string } | null {
  let text: string | null = null;
  let player: { name: string; id: string } | null = null;
  let playerId: string | null = null;

  const visit = (value: unknown, key: string, depth: number) => {
    if (depth > 6) return;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.startsWith(";")) text ??= trimmed.slice(0, 500);
      else if (/^[A-Za-z0-9_]{3,20}:\d+$/.test(trimmed)) player ??= splitNameId(trimmed);
    }
    if (/^(player|user|roblox|sender)_?(id)?$/i.test(key) && /^\d+$/.test(String(value))) {
      playerId ??= String(value);
    }
    if (value && typeof value === "object") {
      for (const [name, child] of Object.entries(value)) visit(child, name, depth + 1);
    }
  };
  visit(rawEvent, "", 0);

  const found = player as { name: string; id: string } | null;
  const robloxId = found?.id ?? playerId;
  return text && robloxId ? { robloxId, name: found?.name ?? null, text } : null;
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
