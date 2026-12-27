import { AsyncLocalStorage } from "node:async_hooks";

import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { Pool } from "pg";

import * as schema from "./schema";
import type { AuditActionType, AuditArea } from "@open8/types";

const globalForDb = globalThis as typeof globalThis & {
  __open8Pool?: Pool;
};

export const pool =
  globalForDb.__open8Pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    // Fail a request instead of queueing it forever when every connection is busy.
    connectionTimeoutMillis: 10_000
  });

if (!globalForDb.__open8Pool) {
  globalForDb.__open8Pool = pool;
  // Without a listener, Postgres dropping an idle connection ends the process. The
  // pool has already discarded the connection and opens a new one when it needs it.
  pool.on("error", (error) => console.error("Lost an idle database connection:", error.message));
}

export const db = drizzle(pool, { schema });

/*
 * Using `db` inside a transaction takes a second connection while holding the first.
 * Enough requests doing that at once leave everyone waiting for each other, so outside
 * production it fails straight away: pass `tx` down instead.
 */
if (process.env.NODE_ENV !== "production") {
  const inTransaction = new AsyncLocalStorage<true>();
  const transaction = db.transaction.bind(db);
  db.transaction = (run, config) =>
    transaction((tx) => inTransaction.run(true, () => run(tx)), config);

  const query = pool.query.bind(pool) as (...args: unknown[]) => unknown;
  const connect = pool.connect.bind(pool) as (...args: unknown[]) => unknown;
  const guard = (run: typeof query) =>
    (...args: unknown[]) => {
      if (inTransaction.getStore()) {
        throw new Error("`db` was used inside a transaction. Pass `tx` to this call instead.");
      }
      return run(...args);
    };
  Object.assign(pool, { query: guard(query), connect: guard(connect) });
}

/** The database or a transaction on it, for helpers that are used in both. */
export type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AuthUserIdentity {
  id: string;
  name: string;
  email?: string | null;
  image?: string | null;
  robloxUserId?: string | null;
}

export async function ensurePlatformAccountForAuthUser(identity: AuthUserIdentity) {
  const existing = await db.query.platformAccounts.findFirst({
    where: eq(schema.platformAccounts.userId, identity.id)
  });

  if (existing) {
    return existing;
  }

  const [created] = await db
    .insert(schema.platformAccounts)
    .values({
      userId: identity.id,
      displayName: identity.name,
      email: identity.email ?? null,
      robloxUserId: identity.robloxUserId ?? identity.id,
      robloxUsername: identity.name
    })
    .returning();

  await recordAuditLog({
    actorAccountId: created.id,
    area: "auth",
    action: "auth.user_mapped",
    objectType: "platform_account",
    objectId: created.id,
    metadata: { authUserId: identity.id }
  });

  return created;
}

export interface AuditLogInput {
  actorAccountId?: string | null;
  area: AuditArea;
  action: AuditActionType;
  objectType: string;
  objectId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(input: AuditLogInput) {
  const [entry] = await db
    .insert(schema.auditLogs)
    .values({
      actorAccountId: input.actorAccountId ?? null,
      area: input.area,
      action: input.action,
      objectType: input.objectType,
      objectId: input.objectId ?? null,
      reason: input.reason ?? null,
      metadata: input.metadata ?? {}
    })
    .returning();

  return entry;
}

export { schema };
