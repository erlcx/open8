import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";
import {
  callStatuses,
  type CallStatus,
  type CadOption,
  type PanicAlert
} from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { lockMembership } from "../lib/authority";
import {
  boardModules,
  requireBoardRead,
  requireCadModule,
  seesBoard,
  type CadAccess
} from "../lib/cad-access";
import { reopenCallWithoutUnits } from "../lib/cad-duty";
import { clearMemberPanic, loadOpenPanics } from "../lib/panic";
import { notifyCadEvent } from "../lib/discord-notify";
import { requireRequestContext } from "../lib/context";
import { offeredOptions, optionLabel, parseOptionKey } from "../lib/cad-options";
import { loadCadLists } from "../lib/cad-settings";
import { lookUpPlate, normalizePlate } from "./cad-records";
import { broadcastCadRealtime } from "../lib/cad-realtime";
import { broadcastPanics } from "../lib/radio-realtime";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import {
  isUuid,
  optionalBoolean,
  optionalNullableString,
  optionalQueryString,
  optionalUuid,
  parseObject,
  requiredString,
  requireUuid
} from "../lib/parse";

/**
 * The CAD dispatch surface: active units and calls. Both are
 * CAD-authoritative — members go on duty in the CAD and dispatch creates/owns calls.
 * In-game state is cross-referenced in the frontend against the single
 * SSE subscription (live location for a unit's member by Roblox id; converting an
 * in-game 911 into a real call), never here — these endpoints own the authoritative
 * state only. Every mutation is audited.
 *
 * Capability gates (no second access layer — same `cad.*` permissions as the rest of
 * the CAD): reading the board (units *and* calls) needs dispatch/units/calls/fire-ems —
 * a responder holding only `cad.units.manage` can read the whole open-call board and any
 * call detail. Going on/off duty and managing your own unit's status needs
 * `cad.units.manage`. Editing a call's details needs `cad.calls.manage`; working the
 * board (create/close/cancel calls, assign/clear units, working status, notes) and
 * overriding another member's unit needs `cad.calls.manage`/`cad.dispatch`; a responder
 * may additionally self-attach/self-clear their own active unit with `cad.units.manage`.
 * `cad.fire_ems.manage` counts as board operator + unit manager throughout — units and
 * calls aren't department-typed, so Fire/EMS works the same shared board.
 */

interface UnitParams {
  unitId: string;
}

interface CallParams {
  callId: string;
}

export type CallSummary = typeof schema.cadCalls.$inferSelect & {
  units: UnitSummary[];
  noteCount: number;
};

export interface CadDispatchSnapshot {
  units: UnitSummary[];
  calls: CallSummary[];
  panics: PanicAlert[];
}

export async function registerCadDispatchRoutes(app: FastifyInstance) {
  // --- units ------------------------------------------------------------------

  /** Active (on-duty) units with member, department, status, and assigned-call summary. */
  app.get(
    "/v1/cad/units",
    async (request: FastifyRequest) => {
      const { access } = await requireCadAccess(request);
      requireBoardRead(access);
      return { units: await loadUnitSummaries() };
    }
  );

  /** Go on duty (as yourself). Body: optional department + callsign. */
  app.post(
    "/v1/cad/units",
    async (request: FastifyRequest) => {
      const { access } = await requireCadAccess(request);

      const body = parseObject(request.body);
      const departmentId = optionalUuid(body.departmentId, "departmentId");
      const callsign = optionalNullableString(body.callsign, "callsign", 60);

      const unit = await applyDutyOn(access, { departmentId, callsign });
      return { unit };
    }
  );

  /** Change a unit's status. Body: status, optional note. */
  app.patch(
    "/v1/cad/units/:unitId/status",
    async (request: FastifyRequest<{ Params: UnitParams }>) => {
      const { access } = await requireCadAccess(request);
      const unit = await ensureActiveUnit(request.params.unitId);

      const body = parseObject(request.body);
      const status = parseOptionKey(body.status, "status", await loadSettableStatuses());
      const note = optionalNullableString(body.note, "note", 500) ?? null;

      const updated = await applyUnitStatusChange(access, unit, status, note);
      return { unit: updated };
    }
  );

  /** Go off duty (clears the unit from any call and ends the active unit). */
  app.post(
    "/v1/cad/units/:unitId/off-duty",
    async (request: FastifyRequest<{ Params: UnitParams }>) => {
      const { access } = await requireCadAccess(request);
      const unit = await ensureActiveUnit(request.params.unitId);
      await applyUnitOffDuty(access, unit);
      return { ok: true };
    }
  );

  /** A unit's status history (most recent first). */
  app.get(
    "/v1/cad/units/:unitId/history",
    async (request: FastifyRequest<{ Params: UnitParams }>) => {
      const { access } = await requireCadAccess(request);
      requireBoardRead(access);
      const unit = await ensureUnit(request.params.unitId);

      const history = await db
        .select()
        .from(schema.cadUnitStatusHistory)
        .where(eq(schema.cadUnitStatusHistory.unitId, unit.id))
        .orderBy(desc(schema.cadUnitStatusHistory.createdAt))
        .limit(100);

      return { history };
    }
  );

  // --- calls ------------------------------------------------------------------

  /** List calls (open by default; `?status=` filters one status). */
  app.get(
    "/v1/cad/calls",
    async (request: FastifyRequest<{ Querystring: { status?: string } }>) => {
      const { access } = await requireCadAccess(request);
      requireBoardRead(access);

      const statusFilter = optionalQueryString(request.query.status, "status", 20);
      const status = statusFilter ? parseCallStatus(statusFilter) : undefined;

      return { calls: await loadCallSummaries(status) };
    }
  );

  /** Call detail: the call, its assigned units, and its notes. */
  app.get(
    "/v1/cad/calls/:callId",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access } = await requireCadAccess(request);
      requireBoardRead(access);
      const call = await ensureCall(request.params.callId);

      const [units, vehicle, notes] = await Promise.all([
        loadUnitSummaries([call.id]),
        call.plate ? lookUpPlate(access, call.plate) : null,
        db
          .select()
          .from(schema.cadCallNotes)
          .where(
            and(eq(schema.cadCallNotes.callId, call.id), isNull(schema.cadCallNotes.archivedAt))
          )
          .orderBy(desc(schema.cadCallNotes.createdAt))
      ]);

      const authorNames = await resolveAccountNames(notes.map((note) => note.authorAccountId));

      return {
        call,
        units,
        vehicle,
        notes: notes.map((note) => ({
          ...note,
          authorName: note.authorAccountId ? authorNames.get(note.authorAccountId) ?? null : null
        }))
      };
    }
  );

  /**
   * Create a call. A board operator creates for the board; a unit self-dispatcher
   * (`cad.calls.self`) starts their own on-view call, which attaches to their
   * on-duty unit. Optionally converts an in-game 911 (`externalRef` dedupes) —
   * board operators only, who can also send units with it (`unitIds`).
   */
  app.post(
    "/v1/cad/calls",
    async (request: FastifyRequest) => {
      const { access, context } = await requireCadAccess(request);
      requireCallStart(access);
      const body = parseObject(request.body);
      const { callPriorities } = await loadCadLists();
      const input = parseCallBody(body, { requireCore: true, callPriorities });
      const call = await createCall(access, {
        ...input,
        type: input.type!,
        attachOwnUnit: optionalBoolean(body.attachOwnUnit, "attachOwnUnit"),
        unitIds: parseUnitIds(body.unitIds)
      });
      return { call };
    }
  );

  /** Update a call's fields and/or working status (not close/cancel — use those actions). */
  app.patch(
    "/v1/cad/calls/:callId",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireCallsManage(access);
      const { callPriorities } = await loadCadLists();

      const call = await changeBoard(async (tx) => {
        const current = await ensureOpenCall(request.params.callId, tx);
        const input = parseCallBody(request.body, {
          requireCore: false,
          callPriorities,
          currentPriority: current.priority
        });

        const patch: Partial<typeof schema.cadCalls.$inferInsert> = { updatedAt: new Date() };
        if (input.type !== undefined) patch.type = input.type;
        if (input.priority !== undefined) patch.priority = input.priority;
        if (input.description !== undefined) patch.description = input.description;
        if (input.location !== undefined) patch.location = input.location;
        if (input.postal !== undefined) patch.postal = input.postal;
        if (input.plate !== undefined) patch.plate = input.plate;

        let statusChanged = false;
        if (input.status !== undefined && input.status !== current.status) {
          if (input.status === "resolved" || input.status === "cancelled") {
            throw validationError("Use the close or cancel action to end a call");
          }
          patch.status = input.status;
          statusChanged = true;
        }

        const [updated] = await tx
          .update(schema.cadCalls)
          .set(patch)
          .where(eq(schema.cadCalls.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: statusChanged ? "call.status_changed" : "call.updated",
          objectType: "cad_call",
          objectId: updated.id,
          metadata: statusChanged ? { from: current.status, to: updated.status } : { source: "cad" }
        });

        return updated;
      });

      await publishDispatchSnapshot();
      return { call };
    }
  );

  /** Assign a unit to a call (board operators any unit; a responder their own). */
  app.post(
    "/v1/cad/calls/:callId/assign",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireBoardRead(access);
      const unitId = requireUuid(parseObject(request.body).unitId, "unitId");

      const { call, unit } = await changeBoard(async (tx) => {
        const unit = await lockActiveUnit(tx, unitId);
        requireUnitAssignControl(access, unit);
        const call = await ensureOpenCall(request.params.callId, tx);
        if (unit.assignedCallId === call.id) {
          throw conflict("That unit is already assigned to this call.");
        }

        await moveUnitToCall(
          tx,
          unit,
          call.id,
          `Assigned to call #${call.callNumber}`,
          context.account.id
        );

        if (call.status === "pending") {
          await tx
            .update(schema.cadCalls)
            .set({ status: "assigned", updatedAt: new Date() })
            .where(eq(schema.cadCalls.id, call.id));
        }

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "call.unit_assigned",
          objectType: "cad_call",
          objectId: call.id,
          metadata: { unitId: unit.id, callNumber: call.callNumber }
        });

        return { call, unit };
      });

      await publishDispatchSnapshot();
      notifyCadEvent(access.community, "calls", {
        title: `Call #${call.callNumber}`,
        description: `**${await unitLabel(unit)}** assigned.`
      });
      return { ok: true };
    }
  );

  /** Clear a unit from a call, back to available (board operators any unit; a responder their own). */
  app.post(
    "/v1/cad/calls/:callId/clear-unit",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireBoardRead(access);
      const unitId = requireUuid(parseObject(request.body).unitId, "unitId");

      const { call, unit } = await changeBoard(async (tx) => {
        const unit = await lockActiveUnit(tx, unitId);
        requireUnitAssignControl(access, unit);
        const call = await ensureCall(request.params.callId, tx);
        if (unit.assignedCallId !== call.id) {
          throw blocked("That unit isn't assigned to this call.");
        }

        await clearUnit(tx, unit.id, context.account.id);
        await reopenCallWithoutUnits(tx, call.id);

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "call.unit_cleared",
          objectType: "cad_call",
          objectId: call.id,
          metadata: { unitId: unit.id, callNumber: call.callNumber }
        });

        return { call, unit };
      });

      await publishDispatchSnapshot();
      notifyCadEvent(access.community, "calls", {
        title: `Call #${call.callNumber}`,
        description: `**${await unitLabel(unit)}** cleared.`
      });
      return { ok: true };
    }
  );

  /** Add a dispatch note to a call. */
  app.post(
    "/v1/cad/calls/:callId/notes",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access, context } = await requireCadAccess(request);
      const call = await ensureCall(request.params.callId);

      // Board operators annotate any call; a self-dispatcher annotates a call
      // their own on-duty unit is attached to.
      const capabilities = caps(access);
      if (!isBoardOperator(capabilities)) {
        const myUnit = isSelfDispatcher(capabilities)
          ? await findOwnActiveUnit(access.membership.id)
          : null;
        if (!myUnit || myUnit.assignedCallId !== call.id) throw forbidden();
      }

      const body = requiredString(parseObject(request.body).body, "body", 1, 2000);

      const note = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.cadCallNotes)
          .values({
            callId: call.id,
            body,
            authorAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "call.note_added",
          objectType: "cad_call",
          objectId: call.id,
          metadata: { noteId: created.id }
        });

        return created;
      });

      await publishDispatchSnapshot();
      return { note: { ...note, authorName: context.account.displayName } };
    }
  );

  /** Set a call's working status (pending/assigned/active) — ending a call is close/cancel. */
  app.post(
    "/v1/cad/calls/:callId/status",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireBoardOperate(access);
      const status = parseCallStatus(parseObject(request.body).status);
      if (status === "resolved" || status === "cancelled") {
        throw validationError("Use the close or cancel action to end a call");
      }

      const updated = await changeBoard(async (tx) => {
        const call = await ensureOpenCall(request.params.callId, tx);
        if (status === call.status) return call;

        const [next] = await tx
          .update(schema.cadCalls)
          .set({ status, updatedAt: new Date() })
          .where(eq(schema.cadCalls.id, call.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "call.status_changed",
          objectType: "cad_call",
          objectId: call.id,
          metadata: { from: call.status, to: status }
        });

        return next;
      });

      await publishDispatchSnapshot();
      return { call: updated };
    }
  );

  /**
   * Close (resolve) a call with an optional closing summary; clears its units. For whoever
   * runs the board, and for a unit alone on a call it started.
   */
  app.post(
    "/v1/cad/calls/:callId/close",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access, context } = await requireCadAccess(request);
      const operator = isBoardOperator(caps(access));
      const summary = optionalNullableString(parseObject(request.body).closingSummary, "closingSummary", 2000) ?? null;

      const call = await changeBoard(async (tx) => {
        const { id, createdByAccountId } = await ensureOpenCall(request.params.callId, tx);
        if (!operator) {
          // An officer ends the stop they started themselves, once nobody else is on it.
          const units = await tx.query.cadUnits.findMany({
            where: and(eq(schema.cadUnits.assignedCallId, id), isNull(schema.cadUnits.offDutyAt))
          });
          const alone = units.length === 1 && units[0].membershipId === access.membership.id;
          if (!alone || createdByAccountId !== context.account.id) throw forbidden();
        }
        await clearCallUnits(tx, id, context.account.id);
        const now = new Date();
        const [next] = await tx
          .update(schema.cadCalls)
          .set({ status: "resolved", closingSummary: summary, resolvedAt: now, updatedAt: now })
          .where(eq(schema.cadCalls.id, id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "call.closed",
          objectType: "cad_call",
          objectId: id,
          metadata: { callNumber: next.callNumber }
        });

        return next;
      });

      await publishDispatchSnapshot();
      notifyCadEvent(access.community, "calls", {
        title: `Call #${call.callNumber} closed`,
        description: summary ?? (call.description || call.type),
        color: 0x57f287
      });
      return { call };
    }
  );

  /** Cancel a call; clears its units. */
  app.post(
    "/v1/cad/calls/:callId/cancel",
    async (request: FastifyRequest<{ Params: CallParams }>) => {
      const { access, context } = await requireCadAccess(request);
      requireBoardOperate(access);

      const call = await changeBoard(async (tx) => {
        const { id } = await ensureOpenCall(request.params.callId, tx);
        await clearCallUnits(tx, id, context.account.id);
        const now = new Date();
        const [next] = await tx
          .update(schema.cadCalls)
          .set({ status: "cancelled", cancelledAt: now, updatedAt: now })
          .where(eq(schema.cadCalls.id, id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "call.cancelled",
          objectType: "cad_call",
          objectId: id,
          metadata: { callNumber: next.callNumber }
        });

        return next;
      });

      await publishDispatchSnapshot();
      notifyCadEvent(access.community, "calls", {
        title: `Call #${call.callNumber} cancelled`,
        description: call.description || call.type,
        color: 0xed4245
      });
      return { call };
    }
  );
}

/**
 * Put a call on the board. Whoever runs the board creates it for anyone; a
 * self-dispatcher (`cad.calls.self`) starts their own, which their on-duty unit is on.
 */
export async function createCall(
  access: CommunityAccess,
  input: CallBody & { type: string; attachOwnUnit?: boolean; unitIds?: string[] }
) {
  const capabilities = caps(access);
  const operator = isBoardOperator(capabilities);
  const selfDispatch = !operator;
  requireCallStart(access);
  // Whoever runs the board may still start a call as their own unit, or send others.
  const attachOwn = selfDispatch || input.attachOwnUnit;
  const sendUnitIds = operator ? (input.unitIds ?? []) : [];

  const { callPriorities } = await loadCadLists();

  // Converting an in-game 911 is a board action, not a self-dispatch one.
  if (selfDispatch && input.externalRef) {
    throw forbidden();
  }

  const call = await changeBoard(async (tx) => {
    if (input.externalRef) {
      const duplicate = await tx.query.cadCalls.findFirst({
        where: eq(schema.cadCalls.externalRef, input.externalRef)
      });
      if (duplicate) {
        throw conflict("That in-game call has already been converted.");
      }
    }

    // A self-dispatched call attaches to the caller's on-duty unit.
    const ownUnit = attachOwn ? await findOwnActiveUnit(access.membership.id, tx) : null;
    const selfUnit = ownUnit && (await lockActiveUnit(tx, ownUnit.id));
    if (attachOwn && !selfUnit) {
      throw blocked("Go on duty to start your own call.");
    }

    const units = selfUnit ? [selfUnit] : [];
    for (const id of sendUnitIds) {
      if (id !== selfUnit?.id) units.push(await lockActiveUnit(tx, id));
    }

    const callNumber = await nextCallNumber(tx);
    const [created] = await tx
      .insert(schema.cadCalls)
      .values({
        callNumber,
        type: input.type,
        priority: input.priority ?? callPriorities.find((priority) => priority.isDefault)!.key,
        description: input.description ?? "",
        location: input.location ?? null,
        postal: input.postal ?? null,
        plate: input.plate ?? null,
        externalRef: input.externalRef ?? null,
        status: units.length > 0 ? "assigned" : "pending",
        createdByAccountId: access.membership.accountId
      })
      .returning();

    await writeAudit(tx, {
      actorAccountId: access.membership.accountId,
      area: "cad",
      action: "call.created",
      objectType: "cad_call",
      objectId: created.id,
      metadata: { callNumber, externalRef: created.externalRef, selfDispatched: Boolean(selfUnit) }
    });

    for (const unit of units) {
      const selfDispatched = unit === selfUnit;
      await moveUnitToCall(
        tx,
        unit,
        created.id,
        `${selfDispatched ? "Self-dispatched" : "Assigned"} to call #${callNumber}`,
        access.membership.accountId
      );
      await writeAudit(tx, {
        actorAccountId: access.membership.accountId,
        area: "cad",
        action: "call.unit_assigned",
        objectType: "cad_call",
        objectId: created.id,
        metadata: { unitId: unit.id, callNumber, selfDispatched }
      });
    }

    return created;
  });

  await publishDispatchSnapshot();
  notifyCadEvent(access.community, "calls", {
    title: `Call #${call.callNumber}: ${call.type}`,
    description:
      [
        call.description,
        call.location && `Location: ${call.location}${call.postal ? ` (${call.postal})` : ""}`,
        `Priority: ${optionLabel(callPriorities, call.priority)}`
      ]
        .filter(Boolean)
        .join("\n")
  });
  return call;
}

// --- access + capability gates ------------------------------------------------

async function requireCadAccess(request: FastifyRequest) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  await requireCadModule(...boardModules);
  return { context, access };
}

function caps(access: CommunityAccess): CadCapabilities {
  return cadCapabilities(access.subject);
}

/**
 * `cad.fire_ems.manage` ("Work Fire/EMS units and calls") counts as a board
 * operator and a unit manager here: units and calls aren't department-typed, so
 * Fire/EMS works the same shared board — there is no narrower scope to grant.
 */

/** A board operator: dispatcher, call manager, or Fire/EMS operator. */
function isBoardOperator(c: CadCapabilities): boolean {
  return c.canManageCalls || c.canDispatch || c.canManageFireEms;
}

/** May run their own unit: go on duty, set status, self-attach. */
function isUnitManager(c: CadCapabilities): boolean {
  return c.canManageUnits || c.canManageFireEms;
}

/**
 * A unit self-dispatcher: a responder who may start their own on-view calls and
 * annotate calls they're attached to, without dispatcher authority over others.
 */
function isSelfDispatcher(c: CadCapabilities): boolean {
  return c.canSelfDispatch && isUnitManager(c);
}

function requireCallStart(access: CommunityAccess) {
  const c = caps(access);
  if (!isBoardOperator(c) && !isSelfDispatcher(c)) throw forbidden();
}

function requireUnitsManage(access: CommunityAccess) {
  if (!isUnitManager(caps(access))) throw forbidden();
}

/** Editing a call's details. */
function requireCallsManage(access: CommunityAccess) {
  const c = caps(access);
  if (!c.canManageCalls && !c.canManageFireEms) throw forbidden();
}

/** Working the board: closing and cancelling calls, their working status. */
function requireBoardOperate(access: CommunityAccess) {
  if (!isBoardOperator(caps(access))) throw forbidden();
}

/**
 * Who may assign/clear a specific unit on a call: a board operator for any unit,
 * or the unit's own member self-attaching/self-clearing.
 */
function requireUnitAssignControl(
  access: CommunityAccess,
  unit: typeof schema.cadUnits.$inferSelect
) {
  const c = caps(access);
  if (isBoardOperator(c)) return;
  if (unit.membershipId === access.membership.id && isUnitManager(c)) return;
  throw forbidden();
}

/**
 * Who may control a unit's own state (status/off-duty): its own member, or a
 * board operator overriding any unit.
 */
function requireUnitControl(access: CommunityAccess, unit: typeof schema.cadUnits.$inferSelect) {
  const c = caps(access);
  if (unit.membershipId === access.membership.id) {
    if (!isUnitManager(c)) throw forbidden();
    return;
  }
  if (!isBoardOperator(c)) throw forbidden();
}

// --- shared action cores (HTTP routes + the bot's internal Discord routes) -----

/** How a unit reads in the Discord CAD log: callsign first, its member as fallback. */
async function unitLabel(unit: {
  callsign: string | null;
  membershipId: string;
}): Promise<string> {
  if (unit.callsign) {
    return unit.callsign;
  }
  const membership = await db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.id, unit.membershipId)
  });
  return membership?.displayName ?? membership?.robloxUsername ?? "A unit";
}

/** The caller's own active unit, if any (drives the Discord /duty commands). */
export async function findOwnActiveUnit(membershipId: string, exec: DbExecutor = db) {
  return (
    (await exec.query.cadUnits.findFirst({
      where: and(eq(schema.cadUnits.membershipId, membershipId), isNull(schema.cadUnits.offDutyAt))
    })) ?? null
  );
}

/**
 * Go on duty as `access`'s member, with the HTTP route's guards (units-manage
 * capability, one active unit, department must be an active assignment).
 */
export async function applyDutyOn(
  access: CommunityAccess,
  input: { departmentId?: string; callsign?: string | null }
) {
  requireUnitsManage(access);
  await requireCadModule(...boardModules);
  const actorAccountId = access.membership.accountId;

  const unit = await db.transaction(async (tx) => {
    // Checked under the same locks as a suspension or a removal from the department, which
    // take units off duty: whichever comes second sees what the other one did.
    const membership = await lockMembership(tx, access.membership.id);
    if (membership?.status !== "active") throw forbidden();
    await lockBoard(tx);

    if (await findOwnActiveUnit(membership.id, tx)) {
      throw conflict("You're already on duty in this community.");
    }

    // A provided department must be one of the member's active assignments; the
    // callsign defaults to that assignment's callsign when not given.
    let callsign = input.callsign ?? null;
    if (input.departmentId) {
      const assignment = await tx.query.memberDepartmentAssignments.findFirst({
        where: and(
          eq(schema.memberDepartmentAssignments.membershipId, membership.id),
          eq(schema.memberDepartmentAssignments.departmentId, input.departmentId),
          isNull(schema.memberDepartmentAssignments.removedAt)
        )
      });
      if (!assignment) {
        throw blocked("You're not assigned to that department.");
      }
      callsign ??= assignment.callsign;
    }

    const [created] = await tx
      .insert(schema.cadUnits)
      .values({
        membershipId: access.membership.id,
        departmentId: input.departmentId ?? null,
        callsign,
        status: "available",
        createdByAccountId: actorAccountId
      })
      .returning();

    await tx.insert(schema.cadUnitStatusHistory).values({
      unitId: created.id,
      status: "available",
      actorAccountId
    });

    await writeAudit(tx, {
      actorAccountId,
      area: "cad",
      action: "unit.on_duty",
      objectType: "cad_unit",
      objectId: created.id,
      metadata: { departmentId: input.departmentId ?? null, callsign }
    });

    return created;
  });

  await publishDispatchSnapshot();
  notifyCadEvent(access.community, "duty", {
    title: "Unit on duty",
    description: `**${await unitLabel(unit)}** went on duty.`
  });
  return unit;
}

/** Change an active unit's status (unit-control gated), record history + audit. */
export async function applyUnitStatusChange(
  access: CommunityAccess,
  unit: typeof schema.cadUnits.$inferSelect,
  status: string,
  note: string | null
) {
  requireUnitControl(access, unit);
  const actorAccountId = access.membership.accountId;

  const updated = await changeBoard(async (tx) => {
    const current = await lockActiveUnit(tx, unit.id);
    const [next] = await tx
      .update(schema.cadUnits)
      .set({ status, updatedAt: new Date() })
      .where(eq(schema.cadUnits.id, unit.id))
      .returning();

    await tx.insert(schema.cadUnitStatusHistory).values({
      unitId: unit.id,
      status,
      note,
      actorAccountId
    });

    await writeAudit(tx, {
      actorAccountId,
      area: "cad",
      action: "unit.status_changed",
      objectType: "cad_unit",
      objectId: unit.id,
      metadata: { from: current.status, to: status, note }
    });

    return next;
  });

  await publishDispatchSnapshot();
  notifyCadEvent(access.community, "duty", {
    title: "Unit status",
    description:
      `**${await unitLabel(unit)}** → **${optionLabel((await loadCadLists()).unitStatuses, status)}**` +
      (note ? `\n${note}` : "")
  });
  return updated;
}

/** Take an active unit off duty (unit-control gated), clearing any call. */
export async function applyUnitOffDuty(
  access: CommunityAccess,
  unit: typeof schema.cadUnits.$inferSelect
) {
  requireUnitControl(access, unit);
  const actorAccountId = access.membership.accountId;

  await changeBoard(async (tx) => {
    const { assignedCallId } = await lockActiveUnit(tx, unit.id);
    const now = new Date();
    await tx
      .update(schema.cadUnits)
      .set({ status: "off_duty", assignedCallId: null, offDutyAt: now, updatedAt: now })
      .where(eq(schema.cadUnits.id, unit.id));

    await tx.insert(schema.cadUnitStatusHistory).values({
      unitId: unit.id,
      status: "off_duty",
      actorAccountId
    });

    await writeAudit(tx, {
      actorAccountId,
      area: "cad",
      action: "unit.off_duty",
      objectType: "cad_unit",
      objectId: unit.id,
      metadata: { previousCallId: assignedCallId }
    });

    if (assignedCallId) await reopenCallWithoutUnits(tx, assignedCallId);
    await clearMemberPanic(tx, unit.membershipId);
  });

  await publishDispatchSnapshot();
  notifyCadEvent(access.community, "duty", {
    title: "Unit off duty",
    description: `**${await unitLabel(unit)}** went off duty.`
  });
}

/** The active-units board, gated the same as the HTTP list route. */
export async function listUnitsBoard(access: CommunityAccess): Promise<UnitSummary[]> {
  requireBoardRead(access);
  await requireCadModule(...boardModules);
  return loadUnitSummaries();
}

/** Statuses a unit can be put on. Off duty has its own action, which also ends the unit. */
export async function loadSettableStatuses(): Promise<CadOption[]> {
  const { unitStatuses } = await loadCadLists();
  return offeredOptions(unitStatuses).filter((status) => status.key !== "off_duty");
}

// --- unit summary loading -----------------------------------------------------

export interface UnitSummary {
  id: string;
  membershipId: string;
  memberName: string;
  robloxUserId: string | null;
  departmentId: string | null;
  department: { name: string; shortName: string | null; color: string } | null;
  callsign: string | null;
  status: string;
  assignedCallId: string | null;
  assignedCallNumber: number | null;
  onDutyAt: string;
  /** When the unit was last updated (status change / assignment) — time-in-status. */
  statusSince: string;
}

/**
 * Active units, optionally restricted to those assigned to a set of calls. Resolves
 * the member name (membership override → account), the live-match Roblox id, the
 * department, and the assigned-call number in one query.
 */
async function loadUnitSummaries(callIds?: string[]): Promise<UnitSummary[]> {
  if (callIds && callIds.length === 0) return [];

  const rows = await db
    .select({
      unit: schema.cadUnits,
      membershipDisplayName: schema.communityMemberships.displayName,
      accountDisplayName: schema.platformAccounts.displayName,
      robloxUserId: schema.platformAccounts.robloxUserId,
      department: {
        name: schema.departments.name,
        shortName: schema.departments.shortName,
        color: schema.departments.color
      },
      assignedCallNumber: schema.cadCalls.callNumber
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
    .leftJoin(schema.cadCalls, eq(schema.cadUnits.assignedCallId, schema.cadCalls.id))
    .where(
      and(
        isNull(schema.cadUnits.offDutyAt),
        callIds ? inArray(schema.cadUnits.assignedCallId, callIds) : undefined
      )
    )
    .orderBy(desc(schema.cadUnits.onDutyAt));

  return rows.map((row) => ({
    id: row.unit.id,
    membershipId: row.unit.membershipId,
    memberName: row.membershipDisplayName ?? row.accountDisplayName,
    robloxUserId: row.robloxUserId,
    departmentId: row.unit.departmentId,
    department: row.department,
    callsign: row.unit.callsign,
    status: row.unit.status,
    assignedCallId: row.unit.assignedCallId,
    assignedCallNumber: row.assignedCallNumber,
    onDutyAt: row.unit.onDutyAt.toISOString(),
    statusSince: row.unit.updatedAt.toISOString()
  }));
}

export async function loadCallSummaries(status?: CallStatus): Promise<CallSummary[]> {
  const calls = await db
    .select()
    .from(schema.cadCalls)
    .where(
      status
        ? eq(schema.cadCalls.status, status)
        : inArray(schema.cadCalls.status, ["pending", "assigned", "active"])
    )
    .orderBy(desc(schema.cadCalls.createdAt))
    .limit(200);

  const callIds = calls.map((call) => call.id);
  const [units, noteCounts] = await Promise.all([
    loadUnitSummaries(callIds),
    noteCountsByCall(callIds)
  ]);

  const unitsByCall = new Map<string, UnitSummary[]>();
  for (const unit of units) {
    if (!unit.assignedCallId) continue;
    const list = unitsByCall.get(unit.assignedCallId) ?? [];
    list.push(unit);
    unitsByCall.set(unit.assignedCallId, list);
  }

  return calls.map((call) => ({
    ...call,
    units: unitsByCall.get(call.id) ?? [],
    noteCount: noteCounts.get(call.id) ?? 0
  }));
}

export async function loadCadDispatchSnapshot(): Promise<CadDispatchSnapshot> {
  const [units, calls, panics] = await Promise.all([
    loadUnitSummaries(),
    loadCallSummaries(),
    loadOpenPanics()
  ]);
  return { units, calls, panics };
}

/** The board as this member may see it: empty without permission to read units and calls. */
export async function loadCadSnapshotFor(cad: CadAccess): Promise<CadDispatchSnapshot> {
  return seesBoard(cad) ? loadCadDispatchSnapshot() : { units: [], calls: [], panics: [] };
}

let publishing: Promise<void> = Promise.resolve();

/**
 * Send everyone the current board. One at a time, so an older snapshot never lands after
 * a newer one. The change is already saved, so failing here doesn't fail the request.
 */
export function publishDispatchSnapshot(): Promise<void> {
  publishing = publishing
    .then(async () => {
      const snapshot = await loadCadDispatchSnapshot();
      const sentAt = new Date().toISOString();
      broadcastCadRealtime({ type: "dispatch.updated", snapshot, sentAt });
      broadcastPanics(snapshot.panics);
    })
    .catch((error) => console.error("Couldn't publish the dispatch board:", error));
  return publishing;
}

async function noteCountsByCall(callIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (callIds.length === 0) return counts;

  const rows = await db
    .select({ callId: schema.cadCallNotes.callId, count: sql<number>`count(*)::int` })
    .from(schema.cadCallNotes)
    .where(and(inArray(schema.cadCallNotes.callId, callIds), isNull(schema.cadCallNotes.archivedAt)))
    .groupBy(schema.cadCallNotes.callId);

  for (const row of rows) counts.set(row.callId, row.count);
  return counts;
}

/** Resolve a set of account ids to display names in one query. */
async function resolveAccountNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: schema.platformAccounts.id, displayName: schema.platformAccounts.displayName })
    .from(schema.platformAccounts)
    .where(inArray(schema.platformAccounts.id, unique));

  return new Map(rows.map((row) => [row.id, row.displayName]));
}

// --- unit/call mutation helpers ----------------------------------------------

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Every change to units and calls reads the board before deciding what to write, so they
 * run one at a time. Anything loaded before taking the lock may be out of date.
 */
export async function lockBoard(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('cad_board'))`);
}

function changeBoard<T>(change: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await lockBoard(tx);
    return change(tx);
  });
}

/** Next sequential call number (max + 1). Only safe inside {@link changeBoard}. */
async function nextCallNumber(tx: Tx): Promise<number> {
  const [row] = await tx
    .select({ max: sql<number>`coalesce(max(${schema.cadCalls.callNumber}), 0)::int` })
    .from(schema.cadCalls);
  return (row?.max ?? 0) + 1;
}

/** Put a unit on a call, en route if it was available, and reopen the call it leaves empty. */
async function moveUnitToCall(
  tx: Tx,
  unit: typeof schema.cadUnits.$inferSelect,
  callId: string,
  note: string,
  actorAccountId: string
) {
  const status = unit.status === "available" ? "en_route" : unit.status;
  await tx
    .update(schema.cadUnits)
    .set({ assignedCallId: callId, status, updatedAt: new Date() })
    .where(eq(schema.cadUnits.id, unit.id));

  if (status !== unit.status) {
    await tx
      .insert(schema.cadUnitStatusHistory)
      .values({ unitId: unit.id, status, note, actorAccountId });
  }
  if (unit.assignedCallId) await reopenCallWithoutUnits(tx, unit.assignedCallId);
}

/** Take one unit off its call, back to available, recording history. */
async function clearUnit(tx: Tx, unitId: string, actorAccountId: string) {
  await tx
    .update(schema.cadUnits)
    .set({ assignedCallId: null, status: "available", updatedAt: new Date() })
    .where(eq(schema.cadUnits.id, unitId));

  await tx.insert(schema.cadUnitStatusHistory).values({
    unitId,
    status: "available",
    note: "Cleared from call",
    actorAccountId
  });
}

/** Clear every active unit assigned to a call (used when closing/cancelling). */
async function clearCallUnits(tx: Tx, callId: string, actorAccountId: string) {
  const units = await tx
    .select({ id: schema.cadUnits.id })
    .from(schema.cadUnits)
    .where(and(eq(schema.cadUnits.assignedCallId, callId), isNull(schema.cadUnits.offDutyAt)))
    .for("update");

  for (const unit of units) {
    await clearUnit(tx, unit.id, actorAccountId);
  }
}

// --- entity loaders -----------------------------------------------------------

async function ensureUnit(unitId: string) {
  if (!isUuid(unitId)) throw notFound("Unit was not found");
  const unit = await db.query.cadUnits.findFirst({
    where: eq(schema.cadUnits.id, unitId)
  });
  if (!unit) throw notFound("Unit was not found");
  return unit;
}

async function ensureActiveUnit(unitId: string) {
  const unit = await ensureUnit(unitId);
  if (unit.offDutyAt) throw blocked("That unit is off duty.");
  return unit;
}

/** An on-duty unit, held so that suspending its member at the same time waits for us. */
async function lockActiveUnit(tx: Tx, unitId: string) {
  const [unit] = await tx
    .select()
    .from(schema.cadUnits)
    .where(eq(schema.cadUnits.id, unitId))
    .for("update");
  if (!unit) throw notFound("Unit was not found");
  if (unit.offDutyAt) throw blocked("That unit is off duty.");
  return unit;
}

/** By id, or by the number people read out ("call 12"). */
async function ensureCall(callId: string, exec: DbExecutor = db) {
  const callNumber = /^\d{1,9}$/.test(callId) ? Number(callId) : null;
  if (callNumber === null && !isUuid(callId)) throw notFound("Call was not found");
  const call = await exec.query.cadCalls.findFirst({
    where:
      callNumber === null
        ? eq(schema.cadCalls.id, callId)
        : eq(schema.cadCalls.callNumber, callNumber)
  });
  if (!call) throw notFound("Call was not found");
  return call;
}

async function ensureOpenCall(callId: string, tx: Tx) {
  const call = await ensureCall(callId, tx);
  if (call.status === "resolved" || call.status === "cancelled") {
    throw blocked("That call is already closed.");
  }
  return call;
}

// --- body parsing -------------------------------------------------------------

/** The units a new call goes out with. */
function parseUnitIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50) {
    throw validationError("unitIds must be a list of units");
  }
  return [...new Set(value.map((id) => requireUuid(id, "unitIds")))];
}

interface CallBody {
  type?: string;
  priority?: string;
  description?: string;
  location?: string | null;
  postal?: string | null;
  plate?: string | null;
  status?: CallStatus;
  externalRef?: string | null;
}

function parseCallBody(
  body: unknown,
  opts: { requireCore: boolean; callPriorities: CadOption[]; currentPriority?: string }
): CallBody {
  const value = parseObject(body);
  return {
    type:
      opts.requireCore || value.type !== undefined
        ? requiredString(value.type, "type", 1, 120)
        : undefined,
    description:
      opts.requireCore || value.description !== undefined
        ? (optionalNullableString(value.description, "description", 2000) ?? "")
        : undefined,
    priority:
      value.priority !== undefined
        ? parseOptionKey(value.priority, "priority", opts.callPriorities, opts.currentPriority)
        : undefined,
    location: optionalNullableString(value.location, "location", 240),
    postal: optionalNullableString(value.postal, "postal", 40),
    plate: optionalPlate(value.plate),
    status: value.status !== undefined ? parseCallStatus(value.status) : undefined,
    externalRef: opts.requireCore
      ? optionalNullableString(value.externalRef, "externalRef", 120) ?? null
      : undefined
  };
}

function optionalPlate(value: unknown) {
  const plate = optionalNullableString(value, "plate", 20);
  return plate ? normalizePlate(plate) || null : plate;
}

function parseCallStatus(value: unknown): CallStatus {
  if (typeof value !== "string" || !(callStatuses as readonly string[]).includes(value)) {
    throw validationError(`status must be one of: ${callStatuses.join(", ")}`);
  }
  return value as CallStatus;
}
