import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { cadCapabilities } from "@openten8/permissions";
import type { CadActivityEntry } from "@openten8/types";

import { getCommunityAccess } from "../lib/access";
import { communityActivity } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { forbidden, validationError } from "../lib/errors";

interface ActivityQuery {
  objectType?: string;
  objectId?: string;
}

const LIMIT = 50;

/**
 * A CAD entity's activity feed: the audit trail (who did what, when) for one
 * object, surfaced in-window. Gated on `cad.records.read` — the same trust
 * boundary as reading records — so actor attribution isn't exposed to every
 * operator. Read-only projection of the existing audit log; no new writes.
 */
export async function registerCadActivityRoutes(app: FastifyInstance) {
  app.get(
    "/v1/cad/activity",
    async (request: FastifyRequest<{ Querystring: ActivityQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!cadCapabilities(access.subject).canReadRecords) throw forbidden();

      const objectType = typeof request.query.objectType === "string" ? request.query.objectType.trim() : "";
      const objectId = typeof request.query.objectId === "string" ? request.query.objectId.trim() : "";
      if (!objectType || !objectId) {
        throw validationError("objectType and objectId are required");
      }

      const rows = await db
        .select()
        .from(schema.auditLogs)
        .where(
          and(
            communityActivity,
            eq(schema.auditLogs.objectType, objectType),
            eq(schema.auditLogs.objectId, objectId)
          )
        )
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(LIMIT);

      const actorIds = [...new Set(rows.map((row) => row.actorAccountId).filter((id): id is string => Boolean(id)))];
      const names = new Map<string, string>();
      if (actorIds.length > 0) {
        const accounts = await db
          .select({ id: schema.platformAccounts.id, displayName: schema.platformAccounts.displayName })
          .from(schema.platformAccounts)
          .where(inArray(schema.platformAccounts.id, actorIds));
        for (const account of accounts) names.set(account.id, account.displayName);
      }

      const entries: CadActivityEntry[] = rows.map((row) => ({
        id: row.id,
        action: row.action,
        actorName: row.actorAccountId ? names.get(row.actorAccountId) ?? null : null,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
        metadata: row.metadata
      }));

      return { entries };
    }
  );
}
