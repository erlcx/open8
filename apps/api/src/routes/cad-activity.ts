import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";
import type { CadActivityEntry } from "@open8/types";

import { getCommunityAccess } from "../lib/access";
import { communityActivity } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { forbidden, validationError } from "../lib/errors";

interface ActivityQuery {
  objectType?: string;
  objectId?: string;
}

const LIMIT = 50;

/** What has an activity feed, and who can open it: the same people who can open the thing. */
const readableBy: Record<string, (can: CadCapabilities) => boolean> = {
  character: (can) => can.canReadRecords || can.canManageCivilians,
  vehicle: (can) => can.canReadRecords || can.canManageVehicles,
  citation: (can) => can.canReadRecords || can.canManageCitations,
  warrant: (can) => can.canReadRecords || can.canManageWarrants,
  arrest: (can) => can.canReadRecords || can.canManageArrests,
  cad_bolo: (can) => can.canReadRecords || can.canManageBolos,
  cad_incident_report: (can) => can.canReadRecords || can.canManageFireEms,
  cad_call: (can) =>
    can.canManageCalls || can.canDispatch || can.canManageFireEms || can.canManageUnits
};

/**
 * A CAD entity's activity feed: the audit trail (who did what, when) for one object,
 * surfaced in-window. The audit log covers the whole site, so only the types above can
 * be asked for, and of the metadata only which fields changed, the new status and a flag's
 * name are passed on.
 */
export async function registerCadActivityRoutes(app: FastifyInstance) {
  app.get(
    "/v1/cad/activity",
    async (request: FastifyRequest<{ Querystring: ActivityQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const objectType = typeof request.query.objectType === "string" ? request.query.objectType.trim() : "";
      const objectId = typeof request.query.objectId === "string" ? request.query.objectId.trim() : "";
      if (!objectType || !objectId) {
        throw validationError("objectType and objectId are required");
      }

      const canRead = Object.hasOwn(readableBy, objectType) ? readableBy[objectType] : undefined;
      if (!canRead?.(cadCapabilities(access.subject))) throw forbidden();

      const rows = await db
        .select()
        .from(schema.auditLogs)
        .where(
          and(
            communityActivity,
            or(
              and(eq(schema.auditLogs.objectType, objectType), eq(schema.auditLogs.objectId, objectId)),
              // A vehicle's flags and notes are part of its story, though each is a thing of its own.
              objectType === "vehicle"
                ? and(
                    inArray(schema.auditLogs.objectType, ["vehicle_flag", "vehicle_note"]),
                    sql`${schema.auditLogs.metadata}->>'vehicleId' = ${objectId}`
                  )
                : undefined
            )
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
        metadata: {
          changedFields: row.metadata.changedFields ?? [],
          status: (row.metadata.transition as { to?: string } | undefined)?.to,
          flag: row.objectType === "vehicle_flag" ? row.metadata.label : undefined
        }
      }));

      return { entries };
    }
  );
}
