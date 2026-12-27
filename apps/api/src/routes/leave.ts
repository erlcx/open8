import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema, type DbExecutor } from "@open8/db";
import { isCommunityOwner } from "@open8/permissions";
import type { AuditActionType, StaffLeave, StaffLeaveRequest } from "@open8/types";

import { departmentsWith, getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { lockMembership } from "../lib/authority";
import { requireRequestContext } from "../lib/context";
import { addDays, dayAt, requiredDay } from "../lib/days";
import { notifyPerson } from "../lib/discord-notify";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { optionalNullableString, parseObject, requiredString } from "../lib/parse";
import { assertMayManage, DAYS_BACK, describeLeave, manageableIn, requireReach } from "./activity";

const { leaveRequests, communityMemberships: memberships, platformAccounts } = schema;

const PAST_SHOWN = 50;
const LONGEST = 365;

type Leave = typeof leaveRequests.$inferSelect;
type Dates = Pick<Leave, "startsOn" | "endsOn">;
type LeaveAction = Extract<AuditActionType, `leave.${string}`>;

interface LeaveParams {
  leaveId: string;
}

export async function registerLeaveRoutes(app: FastifyInstance) {
  /** Everyone's leave in the caller's reach. */
  app.get("/v1/leave", async (request): Promise<StaffLeave> => {
    const access = await getCommunityAccess(await requireRequestContext(request));
    const today = todayIn(access);
    const [waiting, current, past] = await Promise.all([
      loadForStaff(access, eq(leaveRequests.status, "pending"), "oldest"),
      loadForStaff(
        access,
        and(eq(leaveRequests.status, "approved"), gte(leaveRequests.endsOn, today)),
        "soonest"
      ),
      loadForStaff(
        access,
        or(
          eq(leaveRequests.status, "denied"),
          and(eq(leaveRequests.status, "approved"), lte(leaveRequests.endsOn, addDays(today, -1)))
        ),
        "latest"
      )
    ]);
    return { today, waiting, current, past };
  });

  /** Ask for leave. */
  app.post("/v1/leave", async (request) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);
    const today = todayIn(access);
    const input = parseLeave(request.body, today);
    if (input.startsOn < today) throw validationError("Leave can start today or later.");

    return db.transaction(async (tx) => {
      const member = await lockMembership(tx, access.membership.id);
      if (member?.status !== "active") throw forbidden();
      await assertFree(tx, member.id, input, "You already have leave, or asked for it, on some of those days.");
      const [leave] = await tx
        .insert(leaveRequests)
        .values({ ...input, membershipId: member.id })
        .returning();
      await auditLeave(tx, context.account.id, "leave.requested", leave);
      return { leave: describeLeave(leave) };
    });
  });

  /** Put someone on leave without them asking. */
  app.post(
    "/v1/members/:membershipId/leave",
    async (request: FastifyRequest<{ Params: { membershipId: string } }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireReach(access);
      const today = todayIn(access);
      const input = parseLeave(request.body, today);
      if (input.startsOn < addDays(today, -DAYS_BACK)) {
        throw validationError("Leave can start up to a year ago.");
      }

      const { leave, member } = await db.transaction(async (tx) => {
        const member = await lockMembership(tx, request.params.membershipId);
        if (!member) throw notFound("Member was not found");
        await assertMayManage(tx, access, member);
        if (member.status !== "active") throw blocked("Only active members can be on leave.");
        await assertFree(
          tx,
          member.id,
          input,
          "They already have leave, or asked for it, on some of those days."
        );
        const [leave] = await tx
          .insert(leaveRequests)
          .values({
            ...input,
            membershipId: member.id,
            status: "approved",
            decidedByAccountId: context.account.id,
            decidedAt: new Date()
          })
          .returning();
        await auditLeave(tx, context.account.id, "leave.approved", leave);
        return { leave, member };
      });

      if (member.id !== access.membership.id) {
        tell(access, member.accountId, "You've been put on leave", leave, leave.reason, request);
      }
      return { leave: describeLeave(leave) };
    }
  );

  app.post("/v1/leave/:leaveId/approve", (request: FastifyRequest<{ Params: LeaveParams }>) =>
    decide(request, "approved")
  );
  app.post("/v1/leave/:leaveId/deny", (request: FastifyRequest<{ Params: LeaveParams }>) =>
    decide(request, "denied")
  );

  /**
   * Take back a request, or call off leave. Leave that has begun ends the day before
   * instead, so the days they were away still count as leave.
   */
  app.post(
    "/v1/leave/:leaveId/cancel",
    async (request: FastifyRequest<{ Params: LeaveParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const today = todayIn(access);

      const { leave, member, ended } = await db.transaction(async (tx) => {
        const { leave, member } = await lockLeave(tx, request.params.leaveId);
        const own = member.id === access.membership.id;
        if (!own) {
          // Members without the permission don't learn whose requests exist.
          if (departmentsWith(access.subject, "cms.activity.manage").length === 0) {
            throw notFound("Leave was not found");
          }
          await assertMayManage(tx, access, member);
          if (leave.status === "pending") throw conflict("They're waiting for an answer. Approve or deny it.");
        }
        if (leave.status === "denied" || leave.status === "cancelled") {
          throw conflict("This leave was already denied or cancelled.");
        }
        if (leave.status === "approved" && leave.endsOn < today) throw conflict("This leave is already over.");

        const ended = leave.status === "approved" && leave.startsOn < today;
        const [updated] = await tx
          .update(leaveRequests)
          .set(ended ? { endsOn: addDays(today, -1) } : { status: "cancelled" })
          .where(eq(leaveRequests.id, leave.id))
          .returning();
        await auditLeave(tx, context.account.id, "leave.cancelled", leave, { ended });
        return { leave: updated, member, ended };
      });

      if (member.id !== access.membership.id) {
        const title = ended ? "Your leave has ended" : "Your leave was cancelled";
        tell(access, member.accountId, title, leave, null, request);
      }
      return { leave: describeLeave(leave) };
    }
  );
}

/** Requests waiting for an answer that the caller could give. */
export async function countWaitingLeave(access: CommunityAccess) {
  if (departmentsWith(access.subject, "cms.activity.manage").length === 0) return 0;
  const waiting = await loadForStaff(access, eq(leaveRequests.status, "pending"), "oldest");
  return waiting.filter(({ canManage }) => canManage).length;
}

async function decide(
  request: FastifyRequest<{ Params: LeaveParams }>,
  status: "approved" | "denied"
) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  requireReach(access);
  const answer = optionalNullableString(parseObject(request.body ?? {}).answer, "answer", 1000) ?? null;

  const { leave, member } = await db.transaction(async (tx) => {
    const { leave, member } = await lockLeave(tx, request.params.leaveId);
    await assertMayManage(tx, access, member);
    if (leave.status !== "pending") throw conflict("This request has already been answered or taken back.");
    const [updated] = await tx
      .update(leaveRequests)
      .set({ status, answer, decidedByAccountId: context.account.id, decidedAt: new Date() })
      .where(eq(leaveRequests.id, leave.id))
      .returning();
    await auditLeave(tx, context.account.id, `leave.${status}`, updated);
    return { leave: updated, member };
  });

  if (member.id !== access.membership.id) {
    const title = status === "approved" ? "Your leave was approved" : "Your leave wasn't approved";
    tell(access, member.accountId, title, leave, answer, request);
  }
  return { leave: describeLeave(leave) };
}

const todayIn = ({ community }: CommunityAccess) => dayAt(new Date(), community.timezone);

/** Lock a request with its member, so that two decisions can't overlap. */
async function lockLeave(tx: DbExecutor, leaveId: string) {
  const found = await tx.query.leaveRequests.findFirst({ where: eq(leaveRequests.id, leaveId) });
  const member = found && (await lockMembership(tx, found.membershipId));
  // Read after the lock: someone else may just have decided.
  const leave = member && (await tx.query.leaveRequests.findFirst({ where: eq(leaveRequests.id, leaveId) }));
  if (!leave) throw notFound("Leave was not found");
  return { leave, member };
}

/** Refuse days they already have leave on, or asked for. */
async function assertFree(tx: DbExecutor, membershipId: string, dates: Dates, message: string) {
  const taken = await tx.query.leaveRequests.findFirst({
    where: and(
      eq(leaveRequests.membershipId, membershipId),
      inArray(leaveRequests.status, ["pending", "approved"]),
      lte(leaveRequests.startsOn, dates.endsOn),
      gte(leaveRequests.endsOn, dates.startsOn)
    )
  });
  if (taken) throw conflict(message);
}

/** The reason stays off the log: it can be private, and the log is read by more people. */
async function auditLeave(
  tx: DbExecutor,
  actorAccountId: string,
  action: LeaveAction,
  leave: Leave,
  more: Record<string, unknown> = {}
) {
  await writeAudit(tx, {
    actorAccountId,
    area: "member",
    action,
    objectType: "community_membership",
    objectId: leave.membershipId,
    metadata: { leaveId: leave.id, startsOn: leave.startsOn, endsOn: leave.endsOn, ...more }
  });
}

function tell(
  { community }: CommunityAccess,
  accountId: string,
  title: string,
  dates: Dates,
  text: string | null,
  { log }: FastifyRequest
) {
  const format = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  const days =
    dates.startsOn === dates.endsOn
      ? format(dates.startsOn)
      : `${format(dates.startsOn)} to ${format(dates.endsOn)}`;
  notifyPerson(
    community,
    accountId,
    { title, text: [days, text].filter(Boolean).join("\n\n"), path: "/standing", about: "Leave" },
    log
  );
}

const orders = {
  oldest: [asc(leaveRequests.createdAt)],
  soonest: [asc(leaveRequests.startsOn), asc(leaveRequests.endsOn)],
  latest: [desc(leaveRequests.endsOn), desc(leaveRequests.createdAt)]
};

async function loadForStaff(
  access: CommunityAccess,
  where: SQL | undefined,
  order: keyof typeof orders
): Promise<StaffLeaveRequest[]> {
  const reach = requireReach(access);
  const { memberDepartmentAssignments: assignments } = schema;
  const within =
    reach === "all"
      ? undefined
      : inArray(
          memberships.id,
          db
            .select({ id: assignments.membershipId })
            .from(assignments)
            .where(and(inArray(assignments.departmentId, reach), isNull(assignments.removedAt)))
        );
  const decider = alias(platformAccounts, "decider");
  const rows = await db
    .select({
      leave: leaveRequests,
      membership: memberships,
      account: platformAccounts.displayName,
      imageUrl: schema.user.image,
      decidedBy: decider.displayName
    })
    .from(leaveRequests)
    .innerJoin(memberships, eq(leaveRequests.membershipId, memberships.id))
    .innerJoin(platformAccounts, eq(memberships.accountId, platformAccounts.id))
    .leftJoin(schema.user, eq(platformAccounts.userId, schema.user.id))
    .leftJoin(decider, eq(leaveRequests.decidedByAccountId, decider.id))
    .where(and(where, eq(memberships.status, "active"), within))
    .orderBy(...orders[order])
    .limit(order === "latest" ? PAST_SHOWN : 1000);

  const people = new Map(rows.map(({ membership }) => [membership.id, membership]));
  const below = await manageableIn(db, access, [...people.values()]);
  return rows.map(({ leave, membership, account, imageUrl, decidedBy }) => ({
    ...describeLeave(leave),
    member: { id: membership.id, slug: membership.slug, name: membership.displayName ?? account, imageUrl },
    // Nobody is told who decided about them.
    decidedBy:
      membership.id === access.membership.id && !isCommunityOwner(access.subject) ? null : decidedBy,
    canManage: below.has(membership.id)
  }));
}

function parseLeave(body: unknown, today: string) {
  const value = parseObject(body);
  const startsOn = requiredDay(value.startsOn, "startsOn");
  const endsOn = requiredDay(value.endsOn, "endsOn");
  if (endsOn < startsOn) throw validationError("The last day can't be before the first.");
  if (endsOn > addDays(startsOn, LONGEST - 1)) throw validationError("Leave can be up to a year long.");
  if (startsOn > addDays(today, LONGEST)) throw validationError("Leave can start up to a year from now.");
  return { startsOn, endsOn, reason: requiredString(value.reason, "reason", 1, 500) };
}
