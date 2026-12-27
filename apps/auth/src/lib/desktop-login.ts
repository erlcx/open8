import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Server-side state for the desktop (openten8://) login flow. Two short-lived, in-memory
 * stores — the auth service is a single instance and these live for minutes, matching
 * the codebase's in-memory-transient-state pattern (cad/radio realtime). If auth ever
 * scales horizontally, move these to Redis/DB (documented blocker).
 *
 *  - pending: from `initiate` until the Roblox OAuth `callback` completes; holds the
 *    PKCE challenge, keyed by an id carried through the browser via a cookie.
 *  - codes:   the one-time exchange code the browser is redirected back with; redeemed
 *    once by the desktop app with the matching verifier.
 *
 * Only the public challenge is ever stored/transported; the secret verifier lives only
 * in the desktop process and is verified here (hash compare, constant-time).
 */

const PENDING_TTL_MS = 10 * 60 * 1000; // the browser has 10 min to finish OAuth
const CODE_TTL_MS = 2 * 60 * 1000; // the desktop must redeem within 2 min

interface Pending {
  challenge: string;
  expiresAt: number;
}

interface ExchangeCode {
  challenge: string;
  sessionToken: string;
  accountId: string;
  expiresAt: number;
  used: boolean;
}

const pending = new Map<string, Pending>();
const codes = new Map<string, ExchangeCode>();

const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of pending) if (entry.expiresAt < now) pending.delete(id);
  for (const [code, entry] of codes) if (entry.expiresAt < now) codes.delete(code);
}, 60_000);
sweeper.unref();

function base64url(buffer: Buffer): string {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A PKCE S256 challenge is url-safe base64 of a SHA-256 digest (43 chars, no padding). */
export function isValidChallenge(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{20,128}$/.test(value);
}

export function createPending(challenge: string): string {
  const id = randomBytes(24).toString("hex");
  pending.set(id, { challenge, expiresAt: Date.now() + PENDING_TTL_MS });
  return id;
}

/** Consume the pending login (single-use); null if missing/expired. */
export function takePending(id: string | undefined): Pending | null {
  if (!id) return null;
  const entry = pending.get(id);
  if (!entry) return null;
  pending.delete(id);
  if (entry.expiresAt < Date.now()) return null;
  return entry;
}

export function issueCode(input: {
  challenge: string;
  sessionToken: string;
  accountId: string;
}): string {
  const code = base64url(randomBytes(32));
  codes.set(code, {
    challenge: input.challenge,
    sessionToken: input.sessionToken,
    accountId: input.accountId,
    expiresAt: Date.now() + CODE_TTL_MS,
    used: false
  });
  return code;
}

export type RedeemResult =
  | { ok: true; sessionToken: string; accountId: string }
  | { ok: false; error: string };

/**
 * Redeem a one-time code with its verifier. The code is invalidated immediately (before
 * the hash compare) so it can never be replayed, and the verifier is checked against the
 * bound challenge with a constant-time compare.
 */
export function redeemCode(code: unknown, verifier: unknown): RedeemResult {
  if (typeof code !== "string" || typeof verifier !== "string") {
    return { ok: false, error: "invalid_request" };
  }
  const entry = codes.get(code);
  if (!entry) return { ok: false, error: "invalid_code" };
  // Single-use: drop it now, regardless of outcome.
  codes.delete(code);
  if (entry.used || entry.expiresAt < Date.now()) return { ok: false, error: "code_expired" };

  const computed = base64url(createHash("sha256").update(verifier).digest());
  const a = Buffer.from(computed);
  const b = Buffer.from(entry.challenge);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, error: "verifier_mismatch" };
  }
  return { ok: true, sessionToken: entry.sessionToken, accountId: entry.accountId };
}
