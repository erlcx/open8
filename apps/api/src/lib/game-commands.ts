import type { FastifyBaseLogger } from "fastify";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@open8/db";

import { createCall } from "../routes/cad-dispatch";
import { raisePanic } from "../routes/panic";
import { getCommunityAccess } from "./access";
import { boardModules, requireCadModule } from "./cad-access";
import { loadCadLists } from "./cad-settings";
import { ApiError } from "./errors";
import { assertProductOn } from "./products";
import { normalizePlate } from "../routes/cad-records";

export interface GameCommand {
  robloxId: string;
  /** What they typed in the game's chat, e.g. ";ts LKD402 no lights". */
  text: string;
  /** Where they were standing, if the game said. */
  place?: { postal?: string; street?: string; building?: string } | null;
}

/**
 * When a member's command last worked. Typing it over and over, or the game sending one
 * message twice, shouldn't fill the board.
 */
const lastDone = new Map<string, number>();
const REPEAT_MS = 10_000;

/**
 * Do what a member asked for from the game's chat. Returns what to tell them in the game,
 * or null when there's nothing to say: the game asks apps to keep messages few, so it's
 * only for `;test` and for what didn't work. Other bots listen to `;` too, so anything we
 * don't know is left alone, and so is anyone who isn't a member.
 */
export async function runMemberCommand(
  command: GameCommand,
  log: FastifyBaseLogger
): Promise<string | null> {
  const [word, ...rest] = command.text.trim().slice(1).trim().split(/\s+/);
  const name = word?.toLowerCase();
  if (name !== "ts" && name !== "panic" && name !== "test") return null;

  const account = await findMemberAccount(command.robloxId);
  if (!account) return null;
  const repeatKey = `${account.id}:${name}`;
  if (Date.now() - (lastDone.get(repeatKey) ?? 0) < REPEAT_MS) return null;
  lastDone.set(repeatKey, Date.now());

  try {
    const access = await getCommunityAccess({ account, isMutating: true });
    if (name === "test") return "Open8 can read your commands: ;ts PLATE REASON and ;panic";
    assertProductOn(access.community, "cad");
    if (name === "panic") {
      await raisePanic(access, log);
      return null;
    }
    await requireCadModule(...boardModules);
    const { callPriorities } = await loadCadLists();
    await createCall(access, {
      type: "Traffic stop",
      priority: callPriorities.at(-1)?.key,
      description: rest.slice(1).join(" ").slice(0, 2000),
      plate: rest[0] ? normalizePlate(rest[0]).slice(0, 20) || null : null,
      location:
        [command.place?.building, command.place?.street].filter(Boolean).join(" ").slice(0, 240) ||
        null,
      postal: command.place?.postal?.slice(0, 40) ?? null,
      attachOwnUnit: true
    });
    return null;
  } catch (err) {
    lastDone.delete(repeatKey);
    if (err instanceof ApiError && err.statusCode < 500) return err.message;
    throw err;
  }
}

async function findMemberAccount(robloxId: string) {
  const [row] = await db
    .select({ account: schema.platformAccounts })
    .from(schema.communityMemberships)
    .innerJoin(
      schema.platformAccounts,
      eq(schema.platformAccounts.id, schema.communityMemberships.accountId)
    )
    .where(
      and(
        eq(schema.communityMemberships.robloxUserId, robloxId),
        eq(schema.communityMemberships.status, "active")
      )
    )
    .limit(1);
  return row?.account ?? null;
}
