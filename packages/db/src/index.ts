import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { Pool } from "pg";

import * as schema from "./schema";
import type { AuditActionType, AuditArea } from "@openten8/types";

const globalForDb = globalThis as typeof globalThis & {
  __openten8Pool?: Pool;
};

export const pool =
  globalForDb.__openten8Pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL
  });

if (!globalForDb.__openten8Pool) {
  globalForDb.__openten8Pool = pool;
}

export const db = drizzle(pool, { schema });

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
