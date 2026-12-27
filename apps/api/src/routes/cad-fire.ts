import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";
import type { CadOption, PatientVitals } from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireCadModule } from "../lib/cad-access";
import { parseOptionKey } from "../lib/cad-options";
import { loadCadLists, loadCadSettings } from "../lib/cad-settings";
import { requireRequestContext } from "../lib/context";
import { blocked, forbidden, notFound, validationError } from "../lib/errors";
import {
  isUuid,
  optionalNullableString,
  optionalQueryString,
  optionalUuid,
  parseObject,
  requiredString
} from "../lib/parse";

/**
 * The Fire/EMS operational surface. Fire/EMS units and calls
 * reuse the shared dispatch model (`cad_units`/`cad_calls`) — there is no second
 * unit/call type; this route owns only the genuinely-new Fire/EMS artifact: the
 * **incident report**, plus its patient care notes (opt-in) and rescue
 * logs. Every mutation is a staff action and is audited.
 *
 * Capability gates (no second access layer): reading needs `cad.fire_ems.manage` or
 * the general `cad.records.read`; all writes need `cad.fire_ems.manage` (owner
 * implicit). Patient care notes are additionally gated by the community's
 * `cad_settings.fireEms.patientCareNotes` toggle, since they hold sensitive detail.
 */

interface IncidentParams {
  incidentId: string;
}

interface PatientNoteParams extends IncidentParams {
  noteId: string;
}

interface RescueParams extends IncidentParams {
  entryId: string;
}

interface IncidentListQuery {
  status?: string;
  type?: string;
}

export async function registerCadFireRoutes(app: FastifyInstance) {
  /** List incident reports (newest first; filter by status/type). Excludes archived. */
  app.get(
    "/v1/cad/incidents",
    async (request: FastifyRequest<{ Querystring: IncidentListQuery }>) => {
      const { access } = await requireCadAccess(request);
      requireFireRead(access);

      const status = parseStatusQuery(request.query.status);
      const type = optionalQueryString(request.query.type, "type", 60);

      const rows = await db
        .select({
          incident: schema.cadIncidentReports,
          authorName: schema.platformAccounts.displayName,
          department: {
            name: schema.departments.name,
            shortName: schema.departments.shortName,
            color: schema.departments.color
          },
          callNumber: schema.cadCalls.callNumber
        })
        .from(schema.cadIncidentReports)
        .leftJoin(
          schema.platformAccounts,
          eq(schema.cadIncidentReports.authorAccountId, schema.platformAccounts.id)
        )
        .leftJoin(schema.departments, eq(schema.cadIncidentReports.departmentId, schema.departments.id))
        .leftJoin(schema.cadCalls, eq(schema.cadIncidentReports.callId, schema.cadCalls.id))
        .where(
          and(
            isNull(schema.cadIncidentReports.archivedAt),
            status ? eq(schema.cadIncidentReports.status, status) : undefined,
            type ? eq(schema.cadIncidentReports.type, type) : undefined
          )
        )
        .orderBy(desc(schema.cadIncidentReports.occurredAt))
        .limit(200);

      const counts = await childCounts(rows.map((row) => row.incident.id));

      return {
        incidents: rows.map((row) => ({
          ...row.incident,
          authorName: row.authorName,
          department: row.department,
          callNumber: row.callNumber,
          patientNoteCount: counts.patient.get(row.incident.id) ?? 0,
          rescueLogCount: counts.rescue.get(row.incident.id) ?? 0
        })),
        patientCareNotesEnabled: (await loadCadSettings()).fireEms.patientCareNotes
      };
    }
  );

  /** Incident detail: the report, its patient care notes (if enabled), and rescue logs. */
  app.get(
    "/v1/cad/incidents/:incidentId",
    async (request: FastifyRequest<{ Params: IncidentParams }>) => {
      const { access } = await requireCadAccess(request);
      requireFireRead(access);
      const incident = await ensureIncident(request.params.incidentId);
      const settings = await loadCadSettings();

      const [author, department, call, patientNotes, rescueLogs] = await Promise.all([
        incident.authorAccountId ? resolveAccountName(incident.authorAccountId) : Promise.resolve(null),
        incident.departmentId
          ? db.query.departments.findFirst({ where: eq(schema.departments.id, incident.departmentId) })
          : Promise.resolve(null),
        incident.callId
          ? db.query.cadCalls.findFirst({ where: eq(schema.cadCalls.id, incident.callId) })
          : Promise.resolve(null),
        settings.fireEms.patientCareNotes
          ? db
              .select({ note: schema.cadIncidentPatientNotes, characterName: schema.characters.displayName })
              .from(schema.cadIncidentPatientNotes)
              .leftJoin(
                schema.characters,
                eq(schema.cadIncidentPatientNotes.patientCharacterId, schema.characters.id)
              )
              .where(
                and(
                  eq(schema.cadIncidentPatientNotes.incidentId, incident.id),
                  isNull(schema.cadIncidentPatientNotes.archivedAt)
                )
              )
              .orderBy(desc(schema.cadIncidentPatientNotes.createdAt))
          : Promise.resolve([]),
        db
          .select()
          .from(schema.cadIncidentRescueEntries)
          .where(
            and(
              eq(schema.cadIncidentRescueEntries.incidentId, incident.id),
              isNull(schema.cadIncidentRescueEntries.archivedAt)
            )
          )
          .orderBy(desc(schema.cadIncidentRescueEntries.occurredAt))
      ]);

      const authorIds = [
        ...patientNotes.map((row) => row.note.authorAccountId),
        ...rescueLogs.map((entry) => entry.authorAccountId)
      ];
      const names = await resolveAccountNames(authorIds);

      return {
        incident: { ...incident, authorName: author },
        department: department
          ? { name: department.name, shortName: department.shortName, color: department.color }
          : null,
        call: call ? { id: call.id, callNumber: call.callNumber, type: call.type, status: call.status } : null,
        patientCareNotesEnabled: settings.fireEms.patientCareNotes,
        patientNotes: patientNotes.map((row) => ({
          ...row.note,
          patientCharacterName: row.characterName,
          authorName: row.note.authorAccountId ? names.get(row.note.authorAccountId) ?? null : null
        })),
        rescueLogs: rescueLogs.map((entry) => ({
          ...entry,
          authorName: entry.authorAccountId ? names.get(entry.authorAccountId) ?? null : null
        }))
      };
    }
  );

  /** File a new incident report (starts as a draft). */
  app.post(
    "/v1/cad/incidents",
    async (request: FastifyRequest) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);

      const { incidentTypes } = await loadCadLists();
      const input = parseIncidentBody(request.body, { requireCore: true, incidentTypes });
      if (input.callId) await ensureCall(input.callId);
      if (input.departmentId) await ensureDepartment(input.departmentId);

      const incident = await db.transaction(async (tx) => {
        const incidentNumber = await nextIncidentNumber(tx);
        const [created] = await tx
          .insert(schema.cadIncidentReports)
          .values({
            incidentNumber,
            type: input.type!,
            title: input.title!,
            narrative: input.narrative ?? null,
            location: input.location ?? null,
            postal: input.postal ?? null,
            callId: input.callId ?? null,
            departmentId: input.departmentId ?? null,
            occurredAt: input.occurredAt ?? undefined,
            authorAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.created",
          objectType: "cad_incident_report",
          objectId: created.id,
          metadata: { incidentNumber, type: created.type }
        });

        return created;
      });

      return { incident };
    }
  );

  /** Edit an incident report's fields (not its status — use file/archive). */
  app.patch(
    "/v1/cad/incidents/:incidentId",
    async (request: FastifyRequest<{ Params: IncidentParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);
      const current = await ensureIncident(request.params.incidentId);

      const { incidentTypes } = await loadCadLists();
      const input = parseIncidentBody(request.body, {
        requireCore: false,
        incidentTypes,
        currentType: current.type
      });
      if (input.callId) await ensureCall(input.callId);
      if (input.departmentId) await ensureDepartment(input.departmentId);

      const incident = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.cadIncidentReports.$inferInsert> = { updatedAt: new Date() };
        if (input.type !== undefined) patch.type = input.type;
        if (input.title !== undefined) patch.title = input.title;
        if (input.narrative !== undefined) patch.narrative = input.narrative;
        if (input.location !== undefined) patch.location = input.location;
        if (input.postal !== undefined) patch.postal = input.postal;
        if (input.occurredAt !== undefined) patch.occurredAt = input.occurredAt;
        if (input.callIdProvided) patch.callId = input.callId ?? null;
        if (input.departmentIdProvided) patch.departmentId = input.departmentId ?? null;

        const [updated] = await tx
          .update(schema.cadIncidentReports)
          .set(patch)
          .where(eq(schema.cadIncidentReports.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.updated",
          objectType: "cad_incident_report",
          objectId: updated.id,
          metadata: { incidentNumber: updated.incidentNumber }
        });

        return updated;
      });

      return { incident };
    }
  );

  /** Finalize a draft incident report (draft → filed). */
  app.post(
    "/v1/cad/incidents/:incidentId/file",
    async (request: FastifyRequest<{ Params: IncidentParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);
      const current = await ensureIncident(request.params.incidentId);

      const incident = await db.transaction(async (tx) => {
        const now = new Date();
        const [updated] = await tx
          .update(schema.cadIncidentReports)
          .set({ status: "filed", filedAt: now, updatedAt: now })
          .where(
            and(
              eq(schema.cadIncidentReports.id, current.id),
              eq(schema.cadIncidentReports.status, "draft")
            )
          )
          .returning();
        if (!updated) throw blocked("This incident report is already filed.");

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.filed",
          objectType: "cad_incident_report",
          objectId: updated.id,
          metadata: { incidentNumber: updated.incidentNumber }
        });

        return updated;
      });

      return { incident };
    }
  );

  /** Archive (remove) an incident report. */
  app.delete(
    "/v1/cad/incidents/:incidentId",
    async (request: FastifyRequest<{ Params: IncidentParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);
      const current = await ensureIncident(request.params.incidentId);

      await db.transaction(async (tx) => {
        await tx
          .update(schema.cadIncidentReports)
          .set({ archivedAt: new Date(), archivedByAccountId: context.account.id, updatedAt: new Date() })
          .where(eq(schema.cadIncidentReports.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.archived",
          objectType: "cad_incident_report",
          objectId: current.id,
          metadata: { incidentNumber: current.incidentNumber }
        });
      });

      return { ok: true };
    }
  );

  // --- patient care notes (opt-in) --------------------------------------------

  /** Add a patient care note (requires the patient-care-notes toggle). */
  app.post(
    "/v1/cad/incidents/:incidentId/patient-notes",
    async (request: FastifyRequest<{ Params: IncidentParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);
      await requirePatientCareNotes();
      const incident = await ensureIncident(request.params.incidentId);

      const input = parsePatientNoteBody(request.body);
      if (input.patientCharacterId) {
        await ensureCharacter(input.patientCharacterId);
      }

      const note = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.cadIncidentPatientNotes)
          .values({
            incidentId: incident.id,
            patientName: input.patientName,
            patientCharacterId: input.patientCharacterId ?? null,
            chiefComplaint: input.chiefComplaint,
            vitals: input.vitals,
            transport: input.transport,
            narrative: input.narrative,
            authorAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.patient_note_added",
          objectType: "cad_incident_report",
          objectId: incident.id,
          metadata: { noteId: created.id }
        });

        return created;
      });

      return { note: { ...note, authorName: context.account.displayName, patientCharacterName: null } };
    }
  );

  /** Remove (soft-archive) a patient care note. */
  app.delete(
    "/v1/cad/incidents/:incidentId/patient-notes/:noteId",
    async (request: FastifyRequest<{ Params: PatientNoteParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);
      await requirePatientCareNotes();
      const incident = await ensureIncident(request.params.incidentId);
      const note = await ensurePatientNote(incident.id, request.params.noteId);

      await db.transaction(async (tx) => {
        await tx
          .update(schema.cadIncidentPatientNotes)
          .set({ archivedAt: new Date(), archivedByAccountId: context.account.id, updatedAt: new Date() })
          .where(eq(schema.cadIncidentPatientNotes.id, note.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.patient_note_removed",
          objectType: "cad_incident_report",
          objectId: incident.id,
          metadata: { noteId: note.id }
        });
      });

      return { ok: true };
    }
  );

  // --- rescue logs ------------------------------------------------------------

  /** Add a rescue-log entry to an incident. */
  app.post(
    "/v1/cad/incidents/:incidentId/rescue-logs",
    async (request: FastifyRequest<{ Params: IncidentParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);
      const incident = await ensureIncident(request.params.incidentId);

      const input = parseRescueBody(request.body);

      const entry = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.cadIncidentRescueEntries)
          .values({
            incidentId: incident.id,
            description: input.description,
            outcome: input.outcome,
            occurredAt: input.occurredAt ?? undefined,
            authorAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.rescue_logged",
          objectType: "cad_incident_report",
          objectId: incident.id,
          metadata: { entryId: created.id }
        });

        return created;
      });

      return { entry: { ...entry, authorName: context.account.displayName } };
    }
  );

  /** Remove (soft-archive) a rescue-log entry. */
  app.delete(
    "/v1/cad/incidents/:incidentId/rescue-logs/:entryId",
    async (request: FastifyRequest<{ Params: RescueParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireFireManage(access);
      const incident = await ensureIncident(request.params.incidentId);
      const entry = await ensureRescueEntry(incident.id, request.params.entryId);

      await db.transaction(async (tx) => {
        await tx
          .update(schema.cadIncidentRescueEntries)
          .set({ archivedAt: new Date(), archivedByAccountId: context.account.id, updatedAt: new Date() })
          .where(eq(schema.cadIncidentRescueEntries.id, entry.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "incident.rescue_removed",
          objectType: "cad_incident_report",
          objectId: incident.id,
          metadata: { entryId: entry.id }
        });
      });

      return { ok: true };
    }
  );
}

// --- access + capability gates ------------------------------------------------

async function requireCadAccess(request: FastifyRequest) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  await requireCadModule("fire_ems");
  return { context, access };
}

function caps(access: CommunityAccess): CadCapabilities {
  return cadCapabilities(access.subject);
}

/** Read Fire/EMS: the Fire/EMS capability or the general CAD records read. */
function requireFireRead(access: CommunityAccess) {
  const c = caps(access);
  if (!c.canManageFireEms && !c.canReadRecords) throw forbidden();
}

/** Write Fire/EMS (incidents, notes, rescue logs): the Fire/EMS capability. */
function requireFireManage(access: CommunityAccess) {
  if (!caps(access).canManageFireEms) throw forbidden();
}

/** Patient care notes are additionally gated by the community's opt-in toggle. */
async function requirePatientCareNotes() {
  const settings = await loadCadSettings();
  if (!settings.fireEms.patientCareNotes) {
    throw blocked("Patient care notes are turned off for this community.");
  }
}

// --- loaders ------------------------------------------------------------------

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Next sequential incident number (max + 1), held until the transaction ends. */
async function nextIncidentNumber(tx: Tx): Promise<number> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('cad_incident_number'))`);
  const [row] = await tx
    .select({ max: sql<number>`coalesce(max(${schema.cadIncidentReports.incidentNumber}), 0)::int` })
    .from(schema.cadIncidentReports);
  return (row?.max ?? 0) + 1;
}

async function ensureIncident(incidentId: string) {
  if (!isUuid(incidentId)) throw notFound("Incident report was not found");
  const incident = await db.query.cadIncidentReports.findFirst({
    where: eq(schema.cadIncidentReports.id, incidentId)
  });
  if (!incident || incident.archivedAt) throw notFound("Incident report was not found");
  return incident;
}

async function ensureCall(callId: string) {
  const call = await db.query.cadCalls.findFirst({
    where: eq(schema.cadCalls.id, callId)
  });
  if (!call) throw notFound("Call was not found");
  return call;
}

async function ensureDepartment(departmentId: string) {
  const department = await db.query.departments.findFirst({
    where: eq(schema.departments.id, departmentId)
  });
  if (!department || department.archivedAt) throw notFound("Department was not found");
  return department;
}

async function ensureCharacter(characterId: string) {
  const character = await db.query.characters.findFirst({
    where: eq(schema.characters.id, characterId)
  });
  if (!character || character.archivedAt) throw notFound("Character was not found");
  return character;
}

async function ensurePatientNote(incidentId: string, noteId: string) {
  if (!isUuid(noteId)) throw notFound("Patient note was not found");
  const note = await db.query.cadIncidentPatientNotes.findFirst({
    where: and(
      eq(schema.cadIncidentPatientNotes.id, noteId),
      eq(schema.cadIncidentPatientNotes.incidentId, incidentId)
    )
  });
  if (!note || note.archivedAt) throw notFound("Patient note was not found");
  return note;
}

async function ensureRescueEntry(incidentId: string, entryId: string) {
  if (!isUuid(entryId)) throw notFound("Rescue log was not found");
  const entry = await db.query.cadIncidentRescueEntries.findFirst({
    where: and(
      eq(schema.cadIncidentRescueEntries.id, entryId),
      eq(schema.cadIncidentRescueEntries.incidentId, incidentId)
    )
  });
  if (!entry || entry.archivedAt) throw notFound("Rescue log was not found");
  return entry;
}

/** Per-incident counts of active patient notes and rescue logs (for the list). */
async function childCounts(
  incidentIds: string[]
): Promise<{ patient: Map<string, number>; rescue: Map<string, number> }> {
  const patient = new Map<string, number>();
  const rescue = new Map<string, number>();
  if (incidentIds.length === 0) return { patient, rescue };

  const [patientRows, rescueRows] = await Promise.all([
    db
      .select({
        incidentId: schema.cadIncidentPatientNotes.incidentId,
        count: sql<number>`count(*)::int`
      })
      .from(schema.cadIncidentPatientNotes)
      .where(
        and(
          inArray(schema.cadIncidentPatientNotes.incidentId, incidentIds),
          isNull(schema.cadIncidentPatientNotes.archivedAt)
        )
      )
      .groupBy(schema.cadIncidentPatientNotes.incidentId),
    db
      .select({
        incidentId: schema.cadIncidentRescueEntries.incidentId,
        count: sql<number>`count(*)::int`
      })
      .from(schema.cadIncidentRescueEntries)
      .where(
        and(
          inArray(schema.cadIncidentRescueEntries.incidentId, incidentIds),
          isNull(schema.cadIncidentRescueEntries.archivedAt)
        )
      )
      .groupBy(schema.cadIncidentRescueEntries.incidentId)
  ]);

  for (const row of patientRows) patient.set(row.incidentId, row.count);
  for (const row of rescueRows) rescue.set(row.incidentId, row.count);
  return { patient, rescue };
}

async function resolveAccountName(id: string): Promise<string | null> {
  return (await resolveAccountNames([id])).get(id) ?? null;
}

async function resolveAccountNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: schema.platformAccounts.id, displayName: schema.platformAccounts.displayName })
    .from(schema.platformAccounts)
    .where(inArray(schema.platformAccounts.id, unique));

  return new Map(rows.map((row) => [row.id, row.displayName]));
}

// --- body parsing -------------------------------------------------------------

interface IncidentBody {
  type?: string;
  title?: string;
  narrative?: string | null;
  location?: string | null;
  postal?: string | null;
  occurredAt?: Date;
  callId?: string | null;
  callIdProvided: boolean;
  departmentId?: string | null;
  departmentIdProvided: boolean;
}

function parseIncidentBody(
  body: unknown,
  opts: { requireCore: boolean; incidentTypes: CadOption[]; currentType?: string }
): IncidentBody {
  const value = parseObject(body);
  return {
    type:
      opts.requireCore || value.type !== undefined
        ? parseOptionKey(value.type, "type", opts.incidentTypes, opts.currentType)
        : undefined,
    title:
      opts.requireCore || value.title !== undefined
        ? requiredString(value.title, "title", 1, 200)
        : undefined,
    narrative: optionalNullableString(value.narrative, "narrative", 5000),
    location: optionalNullableString(value.location, "location", 240),
    postal: optionalNullableString(value.postal, "postal", 40),
    occurredAt: parseOptionalDate(value.occurredAt, "occurredAt"),
    callId: value.callId !== undefined ? optionalUuid(value.callId, "callId") ?? null : undefined,
    callIdProvided: value.callId !== undefined,
    departmentId:
      value.departmentId !== undefined ? optionalUuid(value.departmentId, "departmentId") ?? null : undefined,
    departmentIdProvided: value.departmentId !== undefined
  };
}

interface PatientNoteBody {
  patientName: string | null;
  patientCharacterId: string | null;
  chiefComplaint: string | null;
  vitals: PatientVitals | null;
  transport: string | null;
  narrative: string;
}

/** Parse the optional structured vitals object (each field is short free text). */
function parseVitals(raw: unknown): PatientVitals | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw validationError("vitals must be a JSON object");
  }
  const value = raw as Record<string, unknown>;
  const vitals: PatientVitals = {};
  for (const key of ["bp", "hr", "rr", "spo2"] as const) {
    const field = value[key];
    if (field === undefined || field === null || field === "") continue;
    if (typeof field !== "string" || field.length > 40) {
      throw validationError(`vitals.${key} must be a short string`);
    }
    vitals[key] = field;
  }
  return Object.keys(vitals).length > 0 ? vitals : null;
}

function parsePatientNoteBody(body: unknown): PatientNoteBody {
  const value = parseObject(body);
  return {
    patientName: optionalNullableString(value.patientName, "patientName", 120) ?? null,
    patientCharacterId: value.patientCharacterId !== undefined
      ? optionalUuid(value.patientCharacterId, "patientCharacterId") ?? null
      : null,
    chiefComplaint: optionalNullableString(value.chiefComplaint, "chiefComplaint", 200) ?? null,
    vitals: parseVitals(value.vitals),
    transport: optionalNullableString(value.transport, "transport", 200) ?? null,
    narrative: requiredString(value.narrative, "narrative", 1, 5000)
  };
}

interface RescueBody {
  description: string;
  outcome: string | null;
  occurredAt?: Date;
}

function parseRescueBody(body: unknown): RescueBody {
  const value = parseObject(body);
  return {
    description: requiredString(value.description, "description", 1, 2000),
    outcome: optionalNullableString(value.outcome, "outcome", 500) ?? null,
    occurredAt: parseOptionalDate(value.occurredAt, "occurredAt")
  };
}

function parseStatusQuery(value: unknown): "draft" | "filed" | undefined {
  const raw = optionalQueryString(value, "status", 20);
  if (raw === undefined) return undefined;
  if (raw !== "draft" && raw !== "filed") {
    throw validationError("status must be one of: draft, filed");
  }
  return raw;
}

function parseOptionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw validationError(`${field} must be a valid date`);
  }
  return new Date(value);
}
