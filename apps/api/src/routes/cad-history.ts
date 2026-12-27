import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, gte, inArray, isNull, lt, not, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { cadCapabilities, type CadCapabilities } from "@openten8/permissions";
import {
  cadHistoryEntityTypes,
  type CadHistoryEntityType,
  type CivilianRecordStatus
} from "@openten8/types";

import { getCommunityAccess } from "../lib/access";
import { loadCadSettings } from "../lib/cad-settings";
import { requireRequestContext } from "../lib/context";
import { forbidden, validationError } from "../lib/errors";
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
/** Safety cap per entity type before the in-memory merge (durable paginated store deferred). */
const FETCH_CAP = 500;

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
      const types = requested ? allowedTypes.filter((type) => requested.includes(type)) : allowedTypes;

      const from = parseDateQuery(request.query.from, "from");
      const to = parseDateQuery(request.query.to, "to");
      const limit = parseIntQuery(request.query.limit, "limit", 1, MAX_LIMIT, DEFAULT_LIMIT);
      const offset = parseIntQuery(request.query.offset, "offset", 0, Number.MAX_SAFE_INTEGER, 0);

      const settings = await loadCadSettings();
      // The owner-set retention window; null means unlimited.
      const retentionDays = settings.history.retentionDays;
      const retentionStart =
        retentionDays == null ? null : new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

      const window = { from, to, retentionStart };

      const groups = await Promise.all(types.map((type) => loadGroup(type, window)));

      const merged = groups
        .flat()
        .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

      return {
        entries: merged.slice(offset, offset + limit),
        total: merged.length,
        limit,
        offset,
        retentionDays
      };
    }
  );
}

// --- per-type visibility gates ------------------------------------------------

function canReadType(c: CadCapabilities, type: CadHistoryEntityType): boolean {
  switch (type) {
    case "call":
    case "note":
      return c.canDispatch || c.canManageCalls;
    case "unit":
      return c.canDispatch || c.canManageUnits || c.canManageCalls;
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

async function loadGroup(type: CadHistoryEntityType, window: Window): Promise<HistoryEntry[]> {
  switch (type) {
    case "call":
      return loadCalls(window);
    case "unit":
      return loadUnits(window);
    case "bolo":
      return loadBolos(window);
    case "warrant":
      return loadRecords("warrant", window);
    case "citation":
      return loadRecords("citation", window);
    case "arrest":
      return loadRecords("arrest", window);
    case "note":
      return loadNotes(window);
  }
}

async function loadCalls(window: Window): Promise<HistoryEntry[]> {
  // A closed call's history timestamp is when it resolved or was cancelled.
  const ts = sql<Date>`coalesce(${schema.cadCalls.resolvedAt}, ${schema.cadCalls.cancelledAt})`;
  const rows = await db
    .select({
      id: schema.cadCalls.id,
      callNumber: schema.cadCalls.callNumber,
      type: schema.cadCalls.type,
      status: schema.cadCalls.status,
      occurredAt: ts
    })
    .from(schema.cadCalls)
    .where(
      and(inArray(schema.cadCalls.status, ["resolved", "cancelled"]), ...dateBounds(ts, window))
    )
    .orderBy(desc(ts))
    .limit(FETCH_CAP);

  return rows.map((row) => ({
    entityType: "call",
    id: row.id,
    title: `Call #${row.callNumber} — ${row.type}`,
    subtitle: null,
    status: row.status,
    occurredAt: toIso(row.occurredAt),
    characterId: null,
    characterName: null,
    callId: row.id,
    callNumber: row.callNumber
  }));
}

async function loadUnits(window: Window): Promise<HistoryEntry[]> {
  const ts = sql<Date>`${schema.cadUnits.offDutyAt}`;
  const rows = await db
    .select({
      id: schema.cadUnits.id,
      callsign: schema.cadUnits.callsign,
      offDutyAt: schema.cadUnits.offDutyAt,
      memberName: schema.communityMemberships.displayName,
      accountName: schema.platformAccounts.displayName,
      departmentName: schema.departments.name
    })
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
    .where(and(not(isNull(schema.cadUnits.offDutyAt)), ...dateBounds(ts, window)))
    .orderBy(desc(schema.cadUnits.offDutyAt))
    .limit(FETCH_CAP);

  return rows.map((row) => {
    const name = row.memberName ?? row.accountName;
    return {
      entityType: "unit" as const,
      id: row.id,
      title: row.callsign ? `${row.callsign} — ${name}` : name,
      subtitle: row.departmentName ?? null,
      status: "off duty",
      occurredAt: toIso(row.offDutyAt!),
      characterId: null,
      characterName: null,
      callId: null,
      callNumber: null
    };
  });
}

async function loadBolos(window: Window): Promise<HistoryEntry[]> {
  // Past BOLOs: inactive (deactivated) or expired. The history timestamp is when it
  // was deactivated, or its expiry. Active, non-expired BOLOs are current, not history.
  const ts = sql<Date>`coalesce(${schema.cadBolos.deactivatedAt}, ${schema.cadBolos.expiresAt})`;
  const past = or(
    eq(schema.cadBolos.active, false),
    and(not(isNull(schema.cadBolos.expiresAt)), lt(schema.cadBolos.expiresAt, new Date()))
  ) as SQL;

  const rows = await db
    .select({
      id: schema.cadBolos.id,
      title: schema.cadBolos.title,
      type: schema.cadBolos.type,
      active: schema.cadBolos.active,
      characterId: schema.cadBolos.characterId,
      characterName: schema.characters.displayName,
      vehiclePlate: schema.vehicles.plate,
      occurredAt: ts
    })
    .from(schema.cadBolos)
    .leftJoin(schema.characters, eq(schema.cadBolos.characterId, schema.characters.id))
    .leftJoin(schema.vehicles, eq(schema.cadBolos.vehicleId, schema.vehicles.id))
    .where(and(past, ...dateBounds(ts, window)))
    .orderBy(desc(ts))
    .limit(FETCH_CAP);

  return rows.map((row) => ({
    entityType: "bolo" as const,
    id: row.id,
    title: row.title,
    subtitle: row.characterName ?? (row.vehiclePlate ? `Plate ${row.vehiclePlate}` : row.type),
    status: row.active ? "expired" : "inactive",
    occurredAt: toIso(row.occurredAt),
    characterId: row.characterId,
    characterName: row.characterName,
    callId: null,
    callNumber: null
  }));
}

async function loadRecords(
  recordType: "warrant" | "citation" | "arrest",
  window: Window
): Promise<HistoryEntry[]> {
  // Closed record states per type; arrests are always history (no status lifecycle).
  const closedStatuses: Record<typeof recordType, CivilianRecordStatus[]> = {
    warrant: ["served", "expired", "voided"],
    citation: ["paid", "voided"],
    arrest: []
  };
  const closed = closedStatuses[recordType];
  const ts = sql<Date>`${schema.civilianRecords.occurredAt}`;

  const rows = await db
    .select({
      id: schema.civilianRecords.id,
      status: schema.civilianRecords.status,
      occurredAt: schema.civilianRecords.occurredAt,
      characterId: schema.characters.id,
      characterName: schema.characters.displayName
    })
    .from(schema.civilianRecords)
    .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
    .where(
      and(
        eq(schema.civilianRecords.recordType, recordType),
        closed.length > 0 ? inArray(schema.civilianRecords.status, closed) : undefined,
        ...dateBounds(ts, window)
      )
    )
    .orderBy(desc(schema.civilianRecords.occurredAt))
    .limit(FETCH_CAP);

  return rows.map((row) => ({
    entityType: recordType,
    id: row.id,
    title: `${capitalize(recordType)} — ${row.characterName}`,
    subtitle: row.characterName,
    status: row.status,
    occurredAt: toIso(row.occurredAt),
    characterId: row.characterId,
    characterName: row.characterName,
    callId: null,
    callNumber: null
  }));
}

async function loadNotes(window: Window): Promise<HistoryEntry[]> {
  // History notes are removed (archived) dispatch notes — they've left the active
  // view but stay in the record. Notes on still-open calls are read from the call.
  const ts = sql<Date>`${schema.cadCallNotes.archivedAt}`;
  const rows = await db
    .select({
      id: schema.cadCallNotes.id,
      body: schema.cadCallNotes.body,
      archivedAt: schema.cadCallNotes.archivedAt,
      callId: schema.cadCalls.id,
      callNumber: schema.cadCalls.callNumber
    })
    .from(schema.cadCallNotes)
    .innerJoin(schema.cadCalls, eq(schema.cadCallNotes.callId, schema.cadCalls.id))
    .where(and(not(isNull(schema.cadCallNotes.archivedAt)), ...dateBounds(ts, window)))
    .orderBy(desc(schema.cadCallNotes.archivedAt))
    .limit(FETCH_CAP);

  return rows.map((row) => ({
    entityType: "note" as const,
    id: row.id,
    title: `Note on call #${row.callNumber}`,
    subtitle: excerpt(row.body),
    status: "removed",
    occurredAt: toIso(row.archivedAt!),
    characterId: null,
    characterName: null,
    callId: row.callId,
    callNumber: row.callNumber
  }));
}

// --- helpers ------------------------------------------------------------------

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function excerpt(value: string, max = 120): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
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
