import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  or,
  sql,
  type AnyColumn,
  type SQL,
  type SQLWrapper
} from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";
import {
  cadHistoryEntityTypes,
  type CadHistoryEntityType,
  type CadModule,
  type CivilianRecordStatus
} from "@open8/types";

import { getCommunityAccess } from "../lib/access";
import { boardModules, canReadBoard } from "../lib/cad-access";
import { loadCadSettings } from "../lib/cad-settings";
import { requireRequestContext } from "../lib/context";
import { forbidden, validationError } from "../lib/errors";
import { loadFieldDefinitions } from "../lib/field-definitions";
import { optionalQueryString } from "../lib/parse";

/**
 * CAD history: a unified, filterable read over the
 * closed/inactive CAD entities — resolved/cancelled calls, completed unit duty
 * sessions, past (inactive/expired) BOLOs, closed warrants/citations, arrest
 * records, and removed dispatch notes. This is a read view over already-modeled
 * entities; it defines no new storage.
 *
 * Retention is a **non-destructive read window** set by `cad_settings.history.retentionDays`.
 * Older history simply isn't returned; nothing is ever deleted (a destructive purge
 * job stays deferred). Visibility is enforced per result type with the same `cad.*`
 * capabilities the surfaces use.
 */

interface HistoryQuery {
  types?: string;
  from?: string;
  to?: string;
  limit?: string;
  offset?: string;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/** A normalized, navigable history row, merged across entity types. */
interface HistoryEntry {
  entityType: CadHistoryEntityType;
  id: string;
  title: string;
  subtitle: string | null;
  status: string | null;
  occurredAt: string;
  characterId: string | null;
  characterName: string | null;
  callId: string | null;
  callNumber: number | null;
  /** When the shift began. Only shifts have one. */
  startedAt: string | null;
}

export async function registerCadHistoryRoutes(app: FastifyInstance) {
  app.get(
    "/v1/cad/history",
    async (request: FastifyRequest<{ Querystring: HistoryQuery }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const c = cadCapabilities(access.subject);

      // The entity types this member may read at all (per-type capability gate).
      const allowedTypes = cadHistoryEntityTypes.filter((type) => canReadType(c, type));
      if (allowedTypes.length === 0) throw forbidden();

      const requested = parseTypes(request.query.types);
      const settings = await loadCadSettings();
      const types = allowedTypes.filter(
        (type) =>
          (!requested || requested.includes(type)) &&
          typeModules[type].some((key) => settings.modules[key])
      );

      const from = parseDateQuery(request.query.from, "from");
      const to = parseDateQuery(request.query.to, "to");
      const limit = parseIntQuery(request.query.limit, "limit", 1, MAX_LIMIT, DEFAULT_LIMIT);
      const offset = parseIntQuery(request.query.offset, "offset", 0, Number.MAX_SAFE_INTEGER, 0);

      // The owner-set retention window; null means unlimited.
      const retentionDays = settings.history.retentionDays;
      const retentionStart =
        retentionDays == null ? null : new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

      const window = { from, to, retentionStart };

      if (types.length === 0) return { entries: [], total: 0, limit, offset, retentionDays };

      const entries = sql.join(
        types.map((type) => groupQuery(type, window)),
        sql` union all `
      );
      const [page, count] = await Promise.all([
        db.execute<HistoryEntry & { values: Record<string, unknown> | null } & Record<string, unknown>>(
          sql`select * from (${entries}) as entries
              order by "occurredAt" desc, id limit ${limit} offset ${offset}`
        ),
        db.execute<{ total: number }>(
          sql`select count(*)::int as total from (${entries}) as entries`
        )
      ]);

      const charges = await chargeReader(page.rows.map(({ entityType }) => entityType));

      return {
        entries: page.rows.map(({ values, ...entry }) => ({
          ...entry,
          subtitle: values ? charges(entry.entityType, values) : entry.subtitle,
          occurredAt: new Date(entry.occurredAt).toISOString(),
          startedAt: entry.startedAt && new Date(entry.startedAt).toISOString()
        })),
        total: count.rows[0].total,
        limit,
        offset,
        retentionDays
      };
    }
  );
}

// --- per-type visibility gates ------------------------------------------------

/** The CAD modules each type belongs to; it's hidden once they are all turned off. */
const typeModules: Record<CadHistoryEntityType, CadModule[]> = {
  call: boardModules,
  note: boardModules,
  unit: boardModules,
  bolo: ["bolos"],
  warrant: ["warrants"],
  citation: ["citations"],
  arrest: ["arrests"]
};

function canReadType(c: CadCapabilities, type: CadHistoryEntityType): boolean {
  switch (type) {
    case "call":
    case "note":
      return c.canDispatch || c.canManageCalls || c.canManageFireEms;
    case "unit":
      return canReadBoard(c);
    case "bolo":
      return c.canReadRecords || c.canManageBolos;
    case "warrant":
      return c.canReadRecords || c.canManageWarrants;
    case "citation":
      return c.canReadRecords || c.canManageCitations;
    case "arrest":
      return c.canReadRecords || c.canManageArrests;
  }
}

// --- group loading ------------------------------------------------------------

interface Window {
  from?: Date;
  to?: Date;
  retentionStart: Date | null;
}

/** Build the date-window predicates for a given timestamp SQL expression. */
function dateBounds(ts: SQL, window: Window): (SQL | undefined)[] {
  return [
    window.retentionStart ? gte(ts, window.retentionStart) : undefined,
    window.from ? gte(ts, window.from) : undefined,
    window.to ? lt(ts, endExclusive(window.to)) : undefined
  ];
}

/**
 * One type's rows as a query with the {@link HistoryEntry} columns, so the types can be
 * joined, ordered and paged by the database.
 */
function groupQuery(type: CadHistoryEntityType, window: Window): SQLWrapper {
  switch (type) {
    case "call":
      return callsQuery(window);
    case "unit":
      return unitsQuery(window);
    case "bolo":
      return bolosQuery(window);
    case "warrant":
    case "citation":
    case "arrest":
      return recordsQuery(type, window);
    case "note":
      return notesQuery(window);
  }
}

type Column = SQL | AnyColumn;

function entryColumns(
  type: CadHistoryEntityType,
  entry: {
    id: Column;
    title: SQL;
    subtitle?: Column;
    status: Column;
    occurredAt: Column;
    characterId?: Column;
    characterName?: Column;
    callId?: Column;
    callNumber?: Column;
    startedAt?: Column;
    values?: Column;
  }
) {
  return {
    entityType: sql`${type}::text`.as("entityType"),
    id: sql`${entry.id}`.as("id"),
    title: entry.title.as("title"),
    subtitle: sql`${entry.subtitle ?? null}::text`.as("subtitle"),
    status: sql`${entry.status}::text`.as("status"),
    occurredAt: sql`${entry.occurredAt}`.as("occurredAt"),
    characterId: sql`${entry.characterId ?? null}::uuid`.as("characterId"),
    characterName: sql`${entry.characterName ?? null}::text`.as("characterName"),
    callId: sql`${entry.callId ?? null}::uuid`.as("callId"),
    callNumber: sql`${entry.callNumber ?? null}::int`.as("callNumber"),
    startedAt: sql`${entry.startedAt ?? null}::timestamptz`.as("startedAt"),
    values: sql`${entry.values ?? null}::jsonb`.as("values")
  };
}

function callsQuery(window: Window) {
  // A closed call's history timestamp is when it resolved or was cancelled.
  const ts = sql`coalesce(${schema.cadCalls.resolvedAt}, ${schema.cadCalls.cancelledAt})`;
  return db
    .select(
      entryColumns("call", {
        id: schema.cadCalls.id,
        title: sql`${schema.cadCalls.type}`,
        status: schema.cadCalls.status,
        occurredAt: ts,
        callId: schema.cadCalls.id,
        callNumber: schema.cadCalls.callNumber
      })
    )
    .from(schema.cadCalls)
    .where(
      and(inArray(schema.cadCalls.status, ["resolved", "cancelled"]), ...dateBounds(ts, window))
    );
}

function unitsQuery(window: Window) {
  const ts = sql`${schema.cadUnits.offDutyAt}`;
  const name = sql`coalesce(${schema.communityMemberships.displayName}, ${schema.platformAccounts.displayName})`;
  return db
    .select(
      entryColumns("unit", {
        id: schema.cadUnits.id,
        title: sql`concat(${schema.cadUnits.callsign} || ', ', ${name})`,
        subtitle: schema.departments.name,
        status: sql`'off duty'`,
        occurredAt: ts,
        startedAt: schema.cadUnits.onDutyAt
      })
    )
    .from(schema.cadUnits)
    .innerJoin(
      schema.communityMemberships,
      eq(schema.cadUnits.membershipId, schema.communityMemberships.id)
    )
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .leftJoin(schema.departments, eq(schema.cadUnits.departmentId, schema.departments.id))
    .where(and(isNotNull(schema.cadUnits.offDutyAt), ...dateBounds(ts, window)));
}

function bolosQuery(window: Window) {
  // Past BOLOs: inactive (deactivated) or expired. The history timestamp is when it
  // was deactivated, or its expiry. Active, non-expired BOLOs are current, not history.
  const ts = sql`coalesce(${schema.cadBolos.deactivatedAt}, ${schema.cadBolos.expiresAt})`;
  return db
    .select(
      entryColumns("bolo", {
        id: schema.cadBolos.id,
        title: sql`${schema.cadBolos.title}`,
        subtitle: sql`coalesce(${schema.characters.displayName}, ${schema.vehicles.plate})`,
        status: sql`case when ${schema.cadBolos.active} then 'expired' else 'inactive' end`,
        occurredAt: ts,
        characterId: schema.cadBolos.characterId,
        characterName: schema.characters.displayName
      })
    )
    .from(schema.cadBolos)
    .leftJoin(schema.characters, eq(schema.cadBolos.characterId, schema.characters.id))
    .leftJoin(schema.vehicles, eq(schema.cadBolos.vehicleId, schema.vehicles.id))
    .where(
      and(
        or(eq(schema.cadBolos.active, false), lt(schema.cadBolos.expiresAt, new Date())),
        ...dateBounds(ts, window)
      )
    );
}

/**
 * Reads what a record was for out of its values: the first field someone wrote in, in the
 * order the community put them.
 */
async function chargeReader(types: CadHistoryEntityType[]) {
  const fields = new Map<string, string[]>();
  await Promise.all(
    (["warrant", "citation", "arrest"] as const)
      .filter((type) => types.includes(type))
      .map(async (type) => {
        const definitions = await loadFieldDefinitions(db, { recordType: type, targetId: null });
        fields.set(type, definitions.filter((field) => field.type === "text").map(({ key }) => key));
      })
  );
  return (type: CadHistoryEntityType, values: Record<string, unknown>) =>
    fields
      .get(type)
      ?.map((key) => values[key])
      .find((value): value is string => typeof value === "string" && value !== "") ?? null;
}

const recordTitles = { warrant: "Warrant", citation: "Citation", arrest: "Arrest" };

/** Closed states per type. Arrests have no status, so they are always history. */
const closedStatuses: Record<keyof typeof recordTitles, CivilianRecordStatus[] | null> = {
  warrant: ["served", "expired", "voided"],
  citation: ["paid", "voided"],
  arrest: null
};

function recordsQuery(recordType: keyof typeof recordTitles, window: Window) {
  const closed = closedStatuses[recordType];
  const ts = sql`${schema.civilianRecords.occurredAt}`;
  return db
    .select(
      entryColumns(recordType, {
        id: schema.civilianRecords.id,
        title: sql`${recordTitles[recordType]}::text`,
        status: schema.civilianRecords.status,
        occurredAt: ts,
        characterId: schema.characters.id,
        characterName: schema.characters.displayName,
        values: schema.civilianRecords.values
      })
    )
    .from(schema.civilianRecords)
    .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
    .where(
      and(
        eq(schema.civilianRecords.recordType, recordType),
        closed ? inArray(schema.civilianRecords.status, closed) : undefined,
        ...dateBounds(ts, window)
      )
    );
}

function notesQuery(window: Window) {
  // History notes are removed (archived) dispatch notes — they've left the active
  // view but stay in the record. Notes on still-open calls are read from the call.
  const ts = sql`${schema.cadCallNotes.archivedAt}`;
  const body = schema.cadCallNotes.body;
  return db
    .select(
      entryColumns("note", {
        id: schema.cadCallNotes.id,
        title: sql`${schema.cadCalls.type}`,
        subtitle: sql`case when length(${body}) > 120 then left(${body}, 119) || '…' else ${body} end`,
        status: sql`'removed'`,
        occurredAt: ts,
        callId: schema.cadCalls.id,
        callNumber: schema.cadCalls.callNumber
      })
    )
    .from(schema.cadCallNotes)
    .innerJoin(schema.cadCalls, eq(schema.cadCallNotes.callId, schema.cadCalls.id))
    .where(and(isNotNull(schema.cadCallNotes.archivedAt), ...dateBounds(ts, window)));
}

// --- query parsing ------------------------------------------------------------

function parseTypes(value: unknown): CadHistoryEntityType[] | undefined {
  const raw = optionalQueryString(value, "types", 200);
  if (raw === undefined) return undefined;
  const parts = raw.split(",").map((part) => part.trim()).filter(Boolean);
  const result: CadHistoryEntityType[] = [];
  for (const part of parts) {
    if (!(cadHistoryEntityTypes as readonly string[]).includes(part)) {
      throw validationError(`types must be a comma-separated list of: ${cadHistoryEntityTypes.join(", ")}`);
    }
    result.push(part as CadHistoryEntityType);
  }
  return result.length > 0 ? result : undefined;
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

function parseIntQuery(value: unknown, field: string, min: number, max: number, fallback: number): number {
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
