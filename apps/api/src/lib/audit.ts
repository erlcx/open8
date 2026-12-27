import { and, ne, notInArray } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import type { AuditActionType, AuditArea } from "@openten8/types";

export interface AuditInput {
  /** Null for system-originated events (e.g. provider webhooks) with no human actor. */
  actorAccountId: string | null;
  area: AuditArea;
  action: AuditActionType;
  objectType: string;
  objectId: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Sign-ins and Discord links are about a person's account, including people who never
 * joined, so nobody reads them through the community's log. Filter every read by this.
 */
export const communityActivity = and(
  ne(schema.auditLogs.area, "auth"),
  notInArray(schema.auditLogs.action, ["discord.account_linked", "discord.account_unlinked"])
);

/**
 * Insert an audit log entry inside a caller-supplied transaction so the audit
 * commits atomically with the change it records. Shared by the civilian-record
 * routes (characters, vehicles, licenses, records).
 */
export async function writeAudit(tx: Pick<typeof db, "insert">, input: AuditInput) {
  await tx.insert(schema.auditLogs).values({
    actorAccountId: input.actorAccountId,
    area: input.area,
    action: input.action,
    objectType: input.objectType,
    objectId: input.objectId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? {}
  });
}
