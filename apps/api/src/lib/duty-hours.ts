import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { schema, type DbExecutor } from "@open8/db";

import { addDays, startOfDay } from "./days";

/**
 * Duty hours: the time members were on duty in the CAD, plus what staff corrected, against
 * what their ranks ask for each week. Weeks and days are the community's.
 */

const MINUTE = 60_000;

/** The departments someone may see hours of. */
export type Reach = "all" | string[];

type Calendar = Pick<typeof schema.community.$inferSelect, "timezone" | "weekStartsOn">;

export interface Week {
  startsOn: string;
  endsOn: string;
  days: { day: string; from: number; to: number }[];
}

/** The week a day is in. Its days are as long as the clocks make them. */
export function weekOf(day: string, { timezone, weekStartsOn }: Calendar): Week {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const startsOn = addDays(day, -((weekday - weekStartsOn + 7) % 7));
  const names = Array.from({ length: 8 }, (_, index) => addDays(startsOn, index));
  const starts = names.map((name) => startOfDay(name, timezone).getTime());
  return {
    startsOn,
    endsOn: names[6],
    days: names.slice(0, 7).map((name, index) => ({ day: name, from: starts[index], to: starts[index + 1] }))
  };
}

/** The week a day is in and the ones before it, latest first. */
export function weeksUntil(day: string, count: number, calendar: Calendar): Week[] {
  const { startsOn } = weekOf(day, calendar);
  return Array.from({ length: count }, (_, index) => weekOf(addDays(startsOn, -7 * index), calendar));
}

/** Everything that decides one member's hours. */
export interface DutyRecord {
  joinedAt: Date | null;
  /** Open while they're still on duty. */
  sessions: { departmentId: string | null; from: Date; to: Date | null }[];
  adjustments: { departmentId: string | null; day: string; minutes: number }[];
  /** What each rank they had asked for, while they had it and it asked that. */
  ranks: { departmentId: string | null; weeklyMinutes: number; from: Date; to: Date | null }[];
  /** Approved leave. */
  leave: { startsOn: string; endsOn: string }[];
}

export interface CountedWeek {
  minutes: number;
  /** One for every ladder that asked for hours. Null is the community's, which counts all duty. */
  requirements: { departmentId: string | null; minutes: number; neededMinutes: number }[];
  leaveDays: number;
  behind: boolean;
}

/** On-duty minutes between two moments, without corrections. */
export function minutesOnDuty(sessions: DutyRecord["sessions"], from: number, to: number, now: number) {
  const total = sessions.reduce((sum, session) => {
    const start = Math.max(session.from.getTime(), from);
    const end = Math.min(session.to?.getTime() ?? now, now, to);
    return sum + Math.max(0, end - start);
  }, 0);
  return Math.floor(total / MINUTE);
}

/** Sessions as they fall on each day of a week, cut at midnight. */
export function sessionsByDay(sessions: DutyRecord["sessions"], week: Week, now: Date) {
  return week.days.flatMap(({ day, from, to }) =>
    sessions
      .filter((session) => session.from.getTime() < to && (session.to ?? now).getTime() > from)
      .sort((a, b) => a.from.getTime() - b.from.getTime())
      .map((session) => {
        // Still running, unless the day it's cut at is over.
        const open = session.to === null && now.getTime() < to;
        return {
          day,
          departmentId: session.departmentId,
          from: new Date(Math.max(session.from.getTime(), from)),
          to: open ? null : new Date(Math.min((session.to ?? now).getTime(), to)),
          minutes: minutesOnDuty([session], from, to, now.getTime())
        };
      })
  );
}

/**
 * What a member did in a week, and what was asked. Each day asks for a seventh of the week,
 * unless they were on leave or hadn't joined, or got the rank only later. So a promotion
 * halfway through asks for some of both.
 */
export function countWeek(record: DutyRecord, week: Week, now: Date, reach: Reach = "all"): CountedWeek {
  const visible = ({ departmentId }: { departmentId: string | null }) =>
    reach === "all" || (departmentId !== null && reach.includes(departmentId));
  const sessions = record.sessions.filter(visible);
  const adjustments = record.adjustments.filter(
    (entry) => visible(entry) && entry.day >= week.startsOn && entry.day <= week.endsOn
  );
  const minutesIn = (departmentId: string | null) => {
    const counts = (entry: { departmentId: string | null }) =>
      departmentId === null || entry.departmentId === departmentId;
    const worked = minutesOnDuty(sessions.filter(counts), week.days[0].from, week.days[6].to, now.getTime());
    return Math.max(0, adjustments.filter(counts).reduce((sum, { minutes }) => sum + minutes, worked));
  };

  const asked = new Map<string | null, number>();
  let leaveDays = 0;
  for (const { day, to } of week.days) {
    if (record.leave.some(({ startsOn, endsOn }) => startsOn <= day && day <= endsOn)) {
      leaveDays += 1;
      continue;
    }
    if (record.joinedAt && record.joinedAt.getTime() >= to) continue;
    // The rank they had when the day ended, so a day never counts for two. For today and
    // the days to come that's the one they have now.
    for (const rank of record.ranks.filter(visible)) {
      if (rank.from.getTime() < to && (!rank.to || rank.to.getTime() >= to)) {
        asked.set(rank.departmentId, (asked.get(rank.departmentId) ?? 0) + rank.weeklyMinutes);
      }
    }
  }

  const requirements = [...asked]
    .map(([departmentId, sevenths]) => ({
      departmentId,
      minutes: minutesIn(departmentId),
      neededMinutes: Math.round(sevenths / 7)
    }))
    .filter(({ neededMinutes }) => neededMinutes > 0);

  return {
    minutes: minutesIn(null),
    requirements,
    leaveDays,
    behind: requirements.some(({ minutes, neededMinutes }) => minutes < neededMinutes)
  };
}

/** The last day of the leave someone is on, or null. Leave that follows on directly counts as one. */
export function leaveUntil(leave: DutyRecord["leave"], today: string): string | null {
  let until: string | null = null;
  for (const { startsOn, endsOn } of [...leave].sort((a, b) => a.startsOn.localeCompare(b.startsOn))) {
    const next = until === null ? today : addDays(until, 1);
    if (startsOn <= next && endsOn >= next) until = endsOn;
  }
  return until;
}

/** The records of these members for a run of weeks, in one query of each kind. */
export async function loadDutyRecords(
  tx: DbExecutor,
  members: Pick<typeof schema.communityMemberships.$inferSelect, "id" | "joinedAt">[],
  weeks: Week[]
): Promise<Map<string, DutyRecord>> {
  const records = new Map<string, DutyRecord>(
    members.map(({ id, joinedAt }) => [id, { joinedAt, sessions: [], adjustments: [], ranks: [], leave: [] }])
  );
  const ids = [...records.keys()];
  const firstDay = weeks.map(({ startsOn }) => startsOn).sort()[0];
  const lastDay = weeks.map(({ endsOn }) => endsOn).sort().at(-1)!;
  const from = new Date(Math.min(...weeks.map(({ days }) => days[0].from)));
  const to = new Date(Math.max(...weeks.map(({ days }) => days[6].to)));

  const { cadUnits, dutyAdjustments, leaveRequests, memberRankAssignments, rankHours, ranks } = schema;
  // One after the other: a transaction has a single connection.
  const sessions = await tx
    .select({
      membershipId: cadUnits.membershipId,
      departmentId: cadUnits.departmentId,
      from: cadUnits.onDutyAt,
      to: cadUnits.offDutyAt
    })
    .from(cadUnits)
    .where(
      and(
        inArray(cadUnits.membershipId, ids),
        lt(cadUnits.onDutyAt, to),
        or(isNull(cadUnits.offDutyAt), gt(cadUnits.offDutyAt, from))
      )
    );
  const adjustments = await tx
    .select({
      membershipId: dutyAdjustments.membershipId,
      departmentId: dutyAdjustments.departmentId,
      day: dutyAdjustments.day,
      minutes: dutyAdjustments.minutes
    })
    .from(dutyAdjustments)
    .where(
      and(
        inArray(dutyAdjustments.membershipId, ids),
        gte(dutyAdjustments.day, firstDay),
        lte(dutyAdjustments.day, lastDay)
      )
    );
  const held = await tx
    .select({
      membershipId: memberRankAssignments.membershipId,
      departmentId: ranks.departmentId,
      rankId: ranks.id,
      from: memberRankAssignments.assignedAt,
      to: memberRankAssignments.removedAt
    })
    .from(memberRankAssignments)
    .innerJoin(ranks, eq(memberRankAssignments.rankId, ranks.id))
    .where(
      and(
        inArray(memberRankAssignments.membershipId, ids),
        lt(memberRankAssignments.assignedAt, to),
        or(isNull(memberRankAssignments.removedAt), gt(memberRankAssignments.removedAt, from))
      )
    );
  const asked = await tx
    .select()
    .from(rankHours)
    .where(inArray(rankHours.rankId, [...new Set(held.map(({ rankId }) => rankId))]))
    .orderBy(asc(rankHours.since));
  const leave = await tx
    .select({
      membershipId: leaveRequests.membershipId,
      startsOn: leaveRequests.startsOn,
      endsOn: leaveRequests.endsOn
    })
    .from(leaveRequests)
    .where(
      and(
        inArray(leaveRequests.membershipId, ids),
        eq(leaveRequests.status, "approved"),
        lte(leaveRequests.startsOn, lastDay),
        gte(leaveRequests.endsOn, firstDay)
      )
    );

  for (const { membershipId, ...entry } of sessions) records.get(membershipId)!.sessions.push(entry);
  for (const { membershipId, ...entry } of adjustments) records.get(membershipId)!.adjustments.push(entry);
  const askedBy = new Map<string, typeof asked>();
  for (const row of asked) askedBy.set(row.rankId, [...(askedBy.get(row.rankId) ?? []), row]);
  for (const { membershipId, rankId, departmentId, from, to } of held) {
    const changes = askedBy.get(rankId) ?? [];
    changes.forEach(({ weeklyMinutes, since }, index) => {
      const until = changes[index + 1]?.since ?? null;
      const start = since > from ? since : from;
      const end = to && (!until || to < until) ? to : until;
      if (weeklyMinutes === null || (end && end <= start)) return;
      records.get(membershipId)!.ranks.push({ departmentId, weeklyMinutes, from: start, to: end });
    });
  }
  for (const { membershipId, ...entry } of leave) records.get(membershipId)!.leave.push(entry);
  return records;
}

/** Until when each of these members is on leave. Those who aren't are left out. */
export async function loadLeaveUntil(tx: DbExecutor, membershipIds: string[], today: string) {
  const { leaveRequests } = schema;
  const rows = await tx
    .select({
      membershipId: leaveRequests.membershipId,
      startsOn: leaveRequests.startsOn,
      endsOn: leaveRequests.endsOn
    })
    .from(leaveRequests)
    .where(
      and(
        inArray(leaveRequests.membershipId, membershipIds),
        eq(leaveRequests.status, "approved"),
        gte(leaveRequests.endsOn, today)
      )
    );
  const byMember = new Map<string, DutyRecord["leave"]>();
  for (const { membershipId, ...leave } of rows) {
    byMember.set(membershipId, [...(byMember.get(membershipId) ?? []), leave]);
  }
  const result = new Map<string, string>();
  for (const [membershipId, leave] of byMember) {
    const until = leaveUntil(leave, today);
    if (until) result.set(membershipId, until);
  }
  return result;
}
