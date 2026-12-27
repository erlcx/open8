import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, count, desc, eq, gte, like, lt, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission, isCommunityOwner } from "@open8/permissions";
import {
  auditActionTypes,
  auditAreas,
  type AuditActionType,
  type AuditArea
} from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { communityActivity } from "../lib/audit";
import { auditNames, isAbout, matchesSearch } from "../lib/audit-names";
import { requireRequestContext } from "../lib/context";
import { forbidden, validationError } from "../lib/errors";
import { optionalQueryString, requireUuid } from "../lib/parse";

interface AuditListQuery {
  actorId?: string;
  area?: string;
  action?: string;
  /** Matches people and things by name. */
  q?: string;
  /** Actions that `q` describes in the client's words, separated by commas. */
  qActions?: string;
  objectId?: string;
  from?: string;
  to?: string;
  limit?: string;
  offset?: string;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

interface ActorRef {
  id: string;
  displayName: string;
  robloxUserId: string | null;
  robloxUsername: string | null;
  imageUrl: string | null;
}

export async function registerAuditRoutes(app: FastifyInstance) {
  app.get("/v1/audit-logs", async (request: FastifyRequest<{ Querystring: AuditListQuery }>) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);
    requireAuditRead(access);

    const actorId = optionalQueryString(request.query.actorId, "actorId", 36);
    const area = parseAreaQuery(request.query.area);
    const action = parseActionQuery(request.query.action);
    const search = optionalQueryString(request.query.q, "q", 100);
    const searchActions =
      optionalQueryString(request.query.qActions, "qActions", 4000)?.split(",").map(parseAction) ?? [];
    const objectId = optionalQueryString(request.query.objectId, "objectId", 120);
    const from = parseDateQuery(request.query.from, "from");
    const to = parseDateQuery(request.query.to, "to");
    const limit = parseIntQuery(request.query.limit, "limit", 1, MAX_LIMIT, DEFAULT_LIMIT);
    const offset = parseIntQuery(request.query.offset, "offset", 0, Number.MAX_SAFE_INTEGER, 0);

    const where = and(
      communityActivity,
      withoutOwnWarnings(access),
      actorId ? eq(schema.auditLogs.actorAccountId, requireUuid(actorId, "actorId")) : undefined,
      area ? eq(schema.auditLogs.area, area) : undefined,
      action ? eq(schema.auditLogs.action, action) : undefined,
      search ? await matchesSearch(search, searchActions) : undefined,
      objectId ? isAbout(objectId) : undefined,
      from ? gte(schema.auditLogs.createdAt, from) : undefined,
      // `to` is an inclusive day boundary: match everything before the next day.
      to ? lt(schema.auditLogs.createdAt, endExclusive(to)) : undefined
    );

    const [rows, totals] = await Promise.all([
      db
        .select({
          log: schema.auditLogs,
          account: schema.platformAccounts,
          membershipId: schema.communityMemberships.id,
          imageUrl: schema.user.image
        })
        .from(schema.auditLogs)
        .leftJoin(
          schema.platformAccounts,
          eq(schema.auditLogs.actorAccountId, schema.platformAccounts.id)
        )
        .leftJoin(
          schema.communityMemberships,
          eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
        )
        .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
        .where(where)
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(limit)
        .offset(offset),
      db.select({ value: count() }).from(schema.auditLogs).where(where)
    ]);

    return {
      entries: rows.map((row) => ({
        ...row.log,
        actor: row.account
          ? { ...serializeActor(row.account, row.imageUrl), membershipId: row.membershipId }
          : null
      })),
      names: await auditNames(
        rows.map((row) => row.log),
        objectId
      ),
      total: totals[0]?.value ?? 0,
      limit,
      offset
    };
  });

  // Everyone who did something in the log. Areas and actions are a fixed list the client has.
  app.get("/v1/audit-logs/filters", async (request: FastifyRequest) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);
    requireAuditRead(access);

    const actors = await db
      .selectDistinct({
        account: schema.platformAccounts,
        imageUrl: schema.user.image
      })
      .from(schema.auditLogs)
      .innerJoin(
        schema.platformAccounts,
        eq(schema.auditLogs.actorAccountId, schema.platformAccounts.id)
      )
      .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
      .where(communityActivity)
      .orderBy(asc(schema.platformAccounts.displayName));

    return { actors: actors.map((row) => serializeActor(row.account, row.imageUrl)) };
  });
}

// === access ================================================================

function requireAuditRead(access: CommunityAccess) {
  if (!hasCommunityPermission(access.subject, "cms.audit.read")) {
    throw forbidden();
  }
}

/** Nobody but the owner gets to look up who warned them. */
function withoutOwnWarnings({ subject, membership }: CommunityAccess): SQL | undefined {
  if (isCommunityOwner(subject)) return undefined;
  const own = and(
    like(sql`${schema.auditLogs.action}::text`, "warning.%"),
    eq(schema.auditLogs.objectId, membership.id)
  );
  return own && sql`${own} is not true`;
}

// === serialization =========================================================

function serializeActor(
  account: typeof schema.platformAccounts.$inferSelect,
  imageUrl: string | null
): ActorRef {
  return {
    id: account.id,
    displayName: account.displayName,
    robloxUserId: account.robloxUserId,
    robloxUsername: account.robloxUsername,
    imageUrl: imageUrl ?? null
  };
}

// === query parsing =========================================================

function parseAreaQuery(value: unknown): AuditArea | undefined {
  const raw = optionalQueryString(value, "area", 40);
  if (raw === undefined) return undefined;
  if (!(auditAreas as readonly string[]).includes(raw)) {
    throw validationError(`area must be one of: ${auditAreas.join(", ")}`);
  }
  return raw as AuditArea;
}

function parseActionQuery(value: unknown): AuditActionType | undefined {
  const raw = optionalQueryString(value, "action", 80);
  return raw === undefined ? undefined : parseAction(raw);
}

function parseAction(raw: string): AuditActionType {
  if (!(auditActionTypes as readonly string[]).includes(raw)) {
    throw validationError(`"${raw}" isn't a known action`);
  }
  return raw as AuditActionType;
}

function parseDateQuery(value: unknown, field: string): Date | undefined {
  const raw = optionalQueryString(value, field, 40);
  if (raw === undefined) return undefined;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw validationError(`${field} must be a valid date`);
  }
  return date;
}

function parseIntQuery(
  value: unknown,
  field: string,
  min: number,
  max: number,
  fallback: number
): number {
  const raw = optionalQueryString(value, field, 20);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw validationError(`${field} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

/** The exclusive upper bound for an inclusive `to` day filter (the next day). */
function endExclusive(date: Date): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + 1);
  return next;
}
