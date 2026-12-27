import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { isCommunityOwner } from "@open8/permissions";
import type {
  DepartmentMark,
  DutyWeek,
  HoursBreakdown,
  HoursWeek,
  LeaveRequest,
  MemberActivity,
  MyActivity
} from "@open8/types";

import { departmentsWith, getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { loadAuthority, lockMembership } from "../lib/authority";
import { requireRequestContext } from "../lib/context";
import { addDays, dayAt, requiredDay } from "../lib/days";
import {
  countWeek,
  leaveUntil,
  loadDutyRecords,
  loadLeaveUntil,
  minutesOnDuty,
  sessionsByDay,
  weekOf,
  weeksUntil,
  type CountedWeek,
  type Reach,
  type Week
} from "../lib/duty-hours";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { optionalUuid, parseObject, requiredString } from "../lib/parse";
import { getMemberDepartments } from "./members";

const KEY = "cms.activity.manage";
/** This week and the ones before it that a person's page goes back to. */
const WEEKS_SHOWN = 8;
const DAY_MINUTES = 24 * 60;
/** Corrections and staff's own entries can go this far back. */
export const DAYS_BACK = 365;

type Membership = typeof schema.communityMemberships.$inferSelect;
type Target = Pick<Membership, "id" | "accountId">;

interface MemberParams {
  membershipId: string;
}

export async function registerActivityRoutes(app: FastifyInstance) {
  /** The caller's own hours and leave. */
  app.get("/v1/my-activity", async (request): Promise<MyActivity> => {
    const access = await getCommunityAccess(await requireRequestContext(request));
    return loadActivity(access, access.membership, "all");
  });

  /** Everyone's week, for staff: the week a day is in, or this one. */
  app.get(
    "/v1/hours",
    async (request: FastifyRequest<{ Querystring: { week?: string } }>): Promise<HoursWeek> => {
      const access = await getCommunityAccess(await requireRequestContext(request));
      const reach = requireReach(access);
      const { community } = access;
      const now = new Date();
      const today = dayAt(now, community.timezone);
      const day = request.query.week === undefined ? today : requiredDay(request.query.week, "week");
      const week = weekOf(day, community);
      assertStarted(week, today);

      const people = (await loadPeople(reach)).filter(
        ({ joinedAt }) => !joinedAt || joinedAt.getTime() < week.days[6].to
      );
      const ids = people.map(({ id }) => id);
      const [records, postings, marks, below, leave] = await Promise.all([
        loadDutyRecords(db, people, [week]),
        getMemberDepartments(ids),
        loadMarks(),
        manageableIn(db, access, people),
        loadLeaveUntil(db, ids, today)
      ]);

      return {
        startsOn: week.startsOn,
        endsOn: week.endsOn,
        isCurrent: today <= week.endsOn,
        members: people.map(({ id, slug, name, imageUrl }) => ({
          member: { id, slug, name, imageUrl },
          departments: (postings.get(id) ?? []).filter(
            (posting) => reach === "all" || reach.includes(posting.id)
          ),
          week: describeWeek(countWeek(records.get(id)!, week, now, reach), week, today, marks),
          onLeaveUntil: leave.get(id) ?? null,
          canManage: below.has(id)
        }))
      };
    }
  );

  /** One person's hours and leave, for staff. */
  app.get(
    "/v1/members/:membershipId/activity",
    async (request: FastifyRequest<{ Params: MemberParams }>): Promise<MemberActivity> => {
      const access = await getCommunityAccess(await requireRequestContext(request));
      const { member, reach } = await requireReachable(access, request.params.membershipId);
      const [activity, below, postings, marks] = await Promise.all([
        loadActivity(access, member, reach),
        manageableIn(db, access, [member]),
        getMemberDepartments([member.id]),
        loadMarks()
      ]);
      const where = member.status === "active" ? below.get(member.id) : undefined;
      const departments = (postings.get(member.id) ?? [])
        .filter(({ id }) => where === "all" || where?.includes(id))
        .map(({ id }) => marks.get(id)!);
      return {
        ...activity,
        canManage: where !== undefined,
        correctIn: where === "all" && departments.length === 0 ? [null] : departments
      };
    }
  );

  /** What someone's hours in a week are made of. */
  app.get(
    "/v1/members/:membershipId/hours/:week",
    async (
      request: FastifyRequest<{ Params: MemberParams & { week: string } }>
    ): Promise<HoursBreakdown> => {
      const access = await getCommunityAccess(await requireRequestContext(request));
      const { member, reach } = await requireReachable(access, request.params.membershipId);
      const week = weekOf(requiredDay(request.params.week, "week"), access.community);
      assertStarted(week, dayAt(new Date(), access.community.timezone));
      // Staff are told as little about their own corrections as anyone else.
      const isOwn = member.id === access.membership.id && !isCommunityOwner(access.subject);
      const { dutyAdjustments, platformAccounts } = schema;
      const [records, corrections, marks] = await Promise.all([
        loadDutyRecords(db, [member], [week]),
        db
          .select({ entry: dutyAdjustments, by: platformAccounts.displayName })
          .from(dutyAdjustments)
          .leftJoin(platformAccounts, eq(dutyAdjustments.createdByAccountId, platformAccounts.id))
          .where(
            and(
              eq(dutyAdjustments.membershipId, member.id),
              gte(dutyAdjustments.day, week.startsOn),
              lte(dutyAdjustments.day, week.endsOn)
            )
          )
          .orderBy(asc(dutyAdjustments.day), asc(dutyAdjustments.createdAt)),
        loadMarks()
      ]);
      const visible = (departmentId: string | null) =>
        reach === "all" || (departmentId !== null && reach.includes(departmentId));
      const mark = (departmentId: string | null) => (departmentId && marks.get(departmentId)) || null;

      return {
        sessions: sessionsByDay(records.get(member.id)!.sessions, week, new Date())
          .filter(({ departmentId }) => visible(departmentId))
          .map(({ departmentId, from, to, ...session }) => ({
            ...session,
            department: mark(departmentId),
            from: from.toISOString(),
            to: to && to.toISOString()
          })),
        corrections: corrections
          .filter(({ entry }) => visible(entry.departmentId))
          .map(({ entry, by }) => ({
            id: entry.id,
            day: entry.day,
            department: mark(entry.departmentId),
            minutes: entry.minutes,
            reason: isOwn ? null : entry.reason,
            by: isOwn ? null : by
          }))
      };
    }
  );

  /** Add time to someone's hours, or take some off. */
  app.post(
    "/v1/members/:membershipId/hours",
    async (request: FastifyRequest<{ Params: MemberParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireReach(access);
      const { timezone } = access.community;
      const today = dayAt(new Date(), timezone);
      const input = parseCorrection(request.body, today);

      return db.transaction(async (tx) => {
        const member = await lockMembership(tx, request.params.membershipId);
        if (!member) throw notFound("Member was not found");
        const where = await assertMayManage(tx, access, member);
        if (member.status !== "active") throw blocked("You can only correct the hours of active members.");
        await assertMayCorrectIn(tx, member.id, where, input.departmentId);
        await assertFitsInDay(tx, access, member, input);

        const [correction] = await tx
          .insert(schema.dutyAdjustments)
          .values({ ...input, membershipId: member.id, createdByAccountId: context.account.id })
          .returning({ id: schema.dutyAdjustments.id });
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "member",
          action: "hours.adjusted",
          objectType: "community_membership",
          objectId: member.id,
          reason: input.reason,
          metadata: { day: input.day, minutes: input.minutes, departmentId: input.departmentId }
        });
        return { id: correction.id };
      });
    }
  );
}

function assertStarted(week: { startsOn: string }, today: string) {
  if (week.startsOn > today) throw validationError("That week hasn't started yet.");
}

// === who may see and do what ===============================================

/** The departments whose people the caller looks after. Throws when there are none. */
export function requireReach(access: CommunityAccess): Reach {
  const reach = departmentsWith(access.subject, KEY);
  if (reach.length === 0) throw forbidden();
  return reach;
}

/**
 * Whom of these people the caller may decide about, and in which departments. Nobody
 * decides about themselves, except the owner.
 */
export async function manageableIn(
  tx: DbExecutor,
  access: CommunityAccess,
  people: Target[]
): Promise<Map<string, Reach>> {
  const reach = departmentsWith(access.subject, KEY);
  if (isCommunityOwner(access.subject)) return new Map(people.map(({ id }) => [id, "all"]));
  const others = people.filter(({ id }) => id !== access.membership.id);
  if (reach === "all") {
    const below = await (await loadAuthority(tx, access, KEY, null)).outranked(others);
    return new Map([...below].map((id) => [id, "all"]));
  }

  const assignments = await loadAssignments(tx, reach);
  const result = new Map<string, string[]>();
  for (const departmentId of reach) {
    const here = others.filter(({ id }) => assignments.get(departmentId)?.has(id));
    for (const id of await (await loadAuthority(tx, access, KEY, departmentId)).outranked(here)) {
      result.set(id, [...(result.get(id) ?? []), departmentId]);
    }
  }
  return result;
}

export async function assertMayManage(tx: DbExecutor, access: CommunityAccess, target: Target) {
  if (target.id === access.membership.id && !isCommunityOwner(access.subject)) {
    throw forbidden("You can't decide about your own hours or leave.");
  }
  const where = (await manageableIn(tx, access, [target])).get(target.id);
  if (!where) throw forbidden("You can only do that for members below your own rank.");
  return where;
}

/** Who is in each of these departments. */
async function loadAssignments(tx: DbExecutor, departmentIds: string[]) {
  const { memberDepartmentAssignments: assignments } = schema;
  const rows = await tx
    .select({ departmentId: assignments.departmentId, membershipId: assignments.membershipId })
    .from(assignments)
    .where(and(inArray(assignments.departmentId, departmentIds), isNull(assignments.removedAt)));
  const byDepartment = new Map<string, Set<string>>();
  for (const { departmentId, membershipId } of rows) {
    byDepartment.set(departmentId, (byDepartment.get(departmentId) ?? new Set()).add(membershipId));
  }
  return byDepartment;
}

async function requireReachable(access: CommunityAccess, membershipId: string) {
  const reach = requireReach(access);
  const member = await db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.id, membershipId)
  });
  if (!member) throw notFound("Member was not found");
  if (reach !== "all") {
    const assignments = await loadAssignments(db, reach);
    if (![...assignments.values()].some((ids) => ids.has(member.id))) throw forbidden();
  }
  return { member, reach };
}

/** Hours can be corrected in a department they're in or were in. */
async function assertMayCorrectIn(
  tx: DbExecutor,
  membershipId: string,
  where: Reach,
  departmentId: string | null
) {
  if (departmentId === null) {
    if (where !== "all") throw forbidden("Choose the department these hours are for.");
    return;
  }
  if (where !== "all" && !where.includes(departmentId)) {
    throw forbidden("You can only correct hours in a department you look after.");
  }
  const { memberDepartmentAssignments: assignments } = schema;
  const known = await tx.query.memberDepartmentAssignments.findFirst({
    where: and(eq(assignments.membershipId, membershipId), eq(assignments.departmentId, departmentId))
  });
  if (!known) throw blocked("They've never been in that department.");
}

/** Nobody has less than nothing on a day, or more than all of it. */
async function assertFitsInDay(
  tx: DbExecutor,
  access: CommunityAccess,
  member: Membership,
  { day, minutes, departmentId }: { day: string; minutes: number; departmentId: string | null }
) {
  const week = weekOf(day, access.community);
  const { from, to } = week.days.find((entry) => entry.day === day)!;
  const record = (await loadDutyRecords(tx, [member], [week])).get(member.id)!;
  const here = (entry: { departmentId: string | null }) => entry.departmentId === departmentId;
  const had = record.adjustments
    .filter((entry) => here(entry) && entry.day === day)
    .reduce(
      (sum, entry) => sum + entry.minutes,
      minutesOnDuty(record.sessions.filter(here), from, to, Date.now())
    );
  if (had + minutes < 0) {
    throw conflict(
      had <= 0
        ? "They have no duty time to take off that day."
        : `They only have ${Math.floor(had / 60)}h ${had % 60}m that day.`
    );
  }
  if (minutes > 0 && had + minutes > DAY_MINUTES) {
    throw conflict("That would be more than 24 hours in one day.");
  }
}

// === reading ===============================================================

/** Active members in reach, by name. */
async function loadPeople(reach: Reach) {
  const { communityMemberships: memberships, platformAccounts, user } = schema;
  const rows = await db
    .select({ membership: memberships, account: platformAccounts.displayName, imageUrl: user.image })
    .from(memberships)
    .innerJoin(platformAccounts, eq(memberships.accountId, platformAccounts.id))
    .leftJoin(user, eq(platformAccounts.userId, user.id))
    .where(eq(memberships.status, "active"));
  const assignments = reach === "all" ? null : await loadAssignments(db, reach);
  const within = assignments && new Set([...assignments.values()].flatMap((ids) => [...ids]));
  return rows
    .filter(({ membership }) => !within || within.has(membership.id))
    .map(({ membership, account, imageUrl }) => ({
      id: membership.id,
      accountId: membership.accountId,
      slug: membership.slug,
      name: membership.displayName ?? account,
      joinedAt: membership.joinedAt,
      imageUrl
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Every department, also those that are gone: old hours still name them. */
async function loadMarks() {
  const { id, name, shortName, color, iconUrl } = schema.departments;
  const rows = await db.select({ id, name, shortName, color, iconUrl }).from(schema.departments);
  return new Map<string, DepartmentMark>(rows.map((row) => [row.id, row]));
}

function describeWeek(
  { requirements, ...counted }: CountedWeek,
  week: Week,
  today: string,
  marks: Map<string, DepartmentMark>
): DutyWeek {
  return {
    ...counted,
    startsOn: week.startsOn,
    endsOn: week.endsOn,
    isCurrent: week.startsOn <= today && today <= week.endsOn,
    requirements: requirements.map(({ departmentId, ...requirement }) => ({
      ...requirement,
      department: (departmentId && marks.get(departmentId)) || null
    }))
  };
}

async function loadActivity(
  { community }: CommunityAccess,
  member: Pick<Membership, "id" | "joinedAt">,
  reach: Reach
): Promise<MyActivity> {
  const now = new Date();
  const today = dayAt(now, community.timezone);
  const { joinedAt } = member;
  const weeks = weeksUntil(today, WEEKS_SHOWN, community).filter(
    ({ days }) => !joinedAt || joinedAt.getTime() < days[6].to
  );
  const { leaveRequests } = schema;
  const [records, marks, leave] = await Promise.all([
    loadDutyRecords(db, [member], weeks),
    loadMarks(),
    db
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.membershipId, member.id), ne(leaveRequests.status, "cancelled")))
      .orderBy(desc(leaveRequests.startsOn), desc(leaveRequests.createdAt))
      .limit(50)
  ]);
  const record = records.get(member.id)!;
  return {
    today,
    weeks: weeks.map((week) => describeWeek(countWeek(record, week, now, reach), week, today, marks)),
    leave: leave.map(describeLeave),
    onLeaveUntil: leaveUntil(
      leave.filter(({ status }) => status === "approved"),
      today
    )
  };
}

/** The caller's week in short, for Home. No week when nothing was asked or done. */
export async function loadOwnWeek({ community, membership }: CommunityAccess) {
  const now = new Date();
  const today = dayAt(now, community.timezone);
  const week = weekOf(today, community);
  const [records, marks, leave] = await Promise.all([
    loadDutyRecords(db, [membership], [week]),
    loadMarks(),
    loadLeaveUntil(db, [membership.id], today)
  ]);
  const counted = countWeek(records.get(membership.id)!, week, now);
  return {
    week:
      counted.requirements.length > 0 || counted.minutes > 0
        ? describeWeek(counted, week, today, marks)
        : null,
    onLeaveUntil: leave.get(membership.id) ?? null
  };
}

/** Safe for the person themselves: it doesn't say who decided. */
export function describeLeave(leave: typeof schema.leaveRequests.$inferSelect): LeaveRequest {
  const { id, startsOn, endsOn, reason, status, answer, createdAt } = leave;
  return { id, startsOn, endsOn, reason, status, answer, createdAt: createdAt.toISOString() };
}

// === writing ===============================================================

function parseCorrection(body: unknown, today: string) {
  const value = parseObject(body);
  const day = requiredDay(value.day, "day");
  if (day > today) throw validationError("Pick a day that has already started.");
  if (day < addDays(today, -DAYS_BACK)) throw validationError("Pick a day in the past year.");
  const { minutes } = value;
  if (!Number.isInteger(minutes) || minutes === 0 || Math.abs(minutes as number) > DAY_MINUTES) {
    throw validationError("Enter a time of up to 24 hours.");
  }
  return {
    day,
    minutes: minutes as number,
    reason: requiredString(value.reason, "reason", 1, 500),
    departmentId: optionalUuid(value.departmentId, "departmentId") ?? null
  };
}
