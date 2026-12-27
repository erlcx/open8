import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, count, desc, eq, exists, gt, inArray, isNotNull, isNull, ne, not, or, sql, sum, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission, isCommunityOwner } from "@open8/permissions";
import type { OwnWarning, StaffWarning, WarnablePerson } from "@open8/types";

import { departmentsWith, getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { loadAuthority, lockMembership } from "../lib/authority";
import { requireRequestContext } from "../lib/context";
import { addDays, dayAt, requiredDay, startOfDay } from "../lib/days";
import { notifyPerson } from "../lib/discord-notify";
import { conflict, forbidden, notFound, validationError } from "../lib/errors";
import { optionalNullableString, parseObject, requiredString, requireUuid } from "../lib/parse";

type Warning = typeof schema.warnings.$inferSelect;
type Membership = typeof schema.communityMemberships.$inferSelect;

const KEY = "cms.warnings.manage";
const PAGE = 50;
const MAX_POINTS = 100;
const MAX_YEARS = 5;

const { warnings, communityMemberships: memberships, platformAccounts } = schema;

const isOpenAppeal = and(
  isNotNull(warnings.appealedAt),
  isNull(warnings.appealAcceptedAt),
  isNull(warnings.appealDeniedAt)
) as SQL;
const countsNow = and(
  isNull(warnings.withdrawnAt),
  or(isNull(warnings.expiresAt), gt(warnings.expiresAt, sql`now()`))
);
const memberName = sql<string>`coalesce(${memberships.displayName}, ${platformAccounts.displayName})`;

interface WarningParams {
  warningId: string;
}

export async function registerWarningRoutes(app: FastifyInstance) {
  /** Open appeals, then everything else from the newest, a page at a time. */
  app.get("/v1/warnings", async (request: FastifyRequest<{ Querystring: { offset?: string } }>) => {
    const access = await getCommunityAccess(await requireRequestContext(request));
    requireSomeReach(access);
    const offset = Number(request.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw validationError("offset must be a whole number");
    }

    const rest = and(visibleTo(access), not(isOpenAppeal));
    const [appeals, latest, [{ total }]] = await Promise.all([
      loadForStaff(access, and(visibleTo(access), isOpenAppeal), { oldestAppealFirst: true }),
      loadForStaff(access, rest, { limit: PAGE, offset }),
      db.select({ total: count() }).from(warnings).where(rest)
    ]);
    return {
      appeals,
      warnings: latest,
      total,
      pointLimit: access.community.warningPointLimit
    };
  });

  /** Everyone the caller could warn, and what about. */
  app.get("/v1/warnings/people", async (request) => {
    const access = await getCommunityAccess(await requireRequestContext(request));
    requireSomeReach(access);

    const members = await db
      .select({
        id: memberships.id,
        accountId: memberships.accountId,
        name: memberName,
        imageUrl: schema.user.image
      })
      .from(memberships)
      .innerJoin(platformAccounts, eq(memberships.accountId, platformAccounts.id))
      .leftJoin(schema.user, eq(platformAccounts.userId, schema.user.id))
      .where(eq(memberships.status, "active"))
      .orderBy(asc(memberName));
    const [about, departments] = await Promise.all([
      loadSubjects(access, members),
      db
        .select({ id: schema.departments.id, name: schema.departments.name })
        .from(schema.departments)
        .where(isNull(schema.departments.archivedAt))
        .orderBy(asc(schema.departments.name))
    ]);

    const people = members.flatMap(({ id, name, imageUrl }): WarnablePerson[] => {
      const subjects = about.get(id);
      return subjects ? [{ id, name, imageUrl, about: subjects }] : [];
    });
    const used = new Set(people.flatMap((person) => person.about));
    return { people, departments: departments.filter(({ id }) => used.has(id)) };
  });

  /** One person's warnings, for the page staff have about them. */
  app.get(
    "/v1/members/:membershipId/warnings",
    async (request: FastifyRequest<{ Params: { membershipId: string } }>) => {
      const access = await getCommunityAccess(await requireRequestContext(request));
      requireSomeReach(access);
      const member = await db.query.communityMemberships.findFirst({
        where: eq(memberships.id, requireUuid(request.params.membershipId, "membershipId"))
      });
      if (!member) throw notFound("Member was not found");
      if (isOwnMatter(access, member.id)) {
        throw forbidden("Your own warnings are under Your standing.");
      }
      if (!(await reaches(db, access, member.id))) throw forbidden();

      const [list, about] = await Promise.all([
        loadForStaff(access, and(visibleTo(access), eq(warnings.membershipId, member.id))),
        member.status === "active" ? loadSubjects(access, [member]) : null
      ]);
      const points = list.reduce((sum, { state, points }) => sum + (state === "counts" ? points : 0), 0);
      return {
        warnings: list,
        points,
        pointLimit: access.community.warningPointLimit,
        canGive: Boolean(about?.has(member.id))
      };
    }
  );

  app.get("/v1/my-warnings", async (request) => {
    const access = await getCommunityAccess(await requireRequestContext(request));
    const rows = await db
      .select({ warning: warnings, department: departmentColumns })
      .from(warnings)
      .leftJoin(schema.departments, eq(warnings.departmentId, schema.departments.id))
      .where(eq(warnings.membershipId, access.membership.id))
      .orderBy(desc(warnings.createdAt));
    const own = rows.map(({ warning, department }) =>
      describeWarning(warning, department, access.community.timezone)
    );
    return { warnings: own };
  });

  app.post("/v1/warnings", async (request) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);
    requireSomeReach(access);
    const input = parseWarning(request.body, access.community.timezone);

    const { warning, member, department } = await db.transaction(async (tx) => {
      const member = await lockMembership(tx, input.membershipId);
      if (!member) throw notFound("Member was not found");
      if (member.id === access.membership.id) throw forbidden("You can't give yourself a warning.");
      if (member.status !== "active") throw conflict("Only active members can get a warning.");
      await assertMayWarn(tx, access, member, input.departmentId);

      const department = input.departmentId
        ? await tx.query.departments.findFirst({
            where: eq(schema.departments.id, input.departmentId)
          })
        : null;
      const [warning] = await tx
        .insert(warnings)
        .values({ ...input, issuedByAccountId: context.account.id })
        .returning();
      await auditWarning(tx, context.account.id, "warning.issued", warning, warning.reason);
      return { warning, member, department };
    });

    const counted = describePoints(warning.points);
    const until = warning.expiresAt
      ? ` It counts until <t:${Math.floor(warning.expiresAt.getTime() / 1000) - 1}:D>.`
      : "";
    notifyPerson(
      access.community,
      member.accountId,
      {
        title: "You got a warning",
        text: `${warning.reason}\n\n${counted}.${until} You can appeal it on the site.`,
        path: "/standing",
        about: department?.name
      },
      request.log
    );
    return { id: warning.id };
  });

  app.post(
    "/v1/warnings/:warningId/withdraw",
    async (request: FastifyRequest<{ Params: WarningParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireSomeReach(access);
      const reason = requiredString(parseObject(request.body).reason, "reason", 1, 500);

      await db.transaction(async (tx) => {
        const { warning } = await lockForDecision(tx, access, request.params.warningId);
        if (warning.withdrawnAt) throw conflict("This warning was already withdrawn.");
        if (hasOpenAppeal(warning)) {
          throw conflict("They appealed this warning. Answer the appeal instead.");
        }
        await tx
          .update(warnings)
          .set({ withdrawnAt: new Date(), withdrawnByAccountId: context.account.id })
          .where(eq(warnings.id, warning.id));
        await auditWarning(tx, context.account.id, "warning.withdrawn", warning, reason);
      });
      return { ok: true };
    }
  );

  /** Only by the person it's about, and once. */
  app.post(
    "/v1/warnings/:warningId/appeal",
    async (request: FastifyRequest<{ Params: WarningParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const warningId = requireUuid(request.params.warningId, "warningId");
      const appeal = requiredString(parseObject(request.body).appeal, "appeal", 1, 2000);

      await db.transaction(async (tx) => {
        await lockMembership(tx, access.membership.id);
        const warning = await tx.query.warnings.findFirst({
          where: and(eq(warnings.id, warningId), eq(warnings.membershipId, access.membership.id))
        });
        if (!warning) throw notFound("Warning was not found");
        if (warning.appealedAt) throw conflict("You already appealed this warning.");
        if (stateOf(warning) !== "counts") throw conflict("This warning no longer counts.");
        await tx
          .update(warnings)
          .set({ appeal, appealedAt: new Date() })
          .where(eq(warnings.id, warning.id));
        await auditWarning(tx, context.account.id, "warning.appealed", warning);
      });
      return { ok: true };
    }
  );

  app.post(
    "/v1/warnings/:warningId/appeal/accept",
    (request: FastifyRequest<{ Params: WarningParams }>) => answerAppeal(request, true)
  );
  app.post(
    "/v1/warnings/:warningId/appeal/deny",
    (request: FastifyRequest<{ Params: WarningParams }>) => answerAppeal(request, false)
  );
}

/** Appeals waiting for an answer that the caller could give. */
export async function countWaitingAppeals(access: CommunityAccess) {
  if (!hasSomeReach(access)) return 0;
  const open = await db
    .select({ warning: warnings, accountId: memberships.accountId })
    .from(warnings)
    .innerJoin(memberships, eq(warnings.membershipId, memberships.id))
    .where(and(visibleTo(access), isOpenAppeal));
  return (await manageable(access, open)).size;
}

/** Warnings that count against someone now. */
export async function countOwnWarnings(membershipId: string) {
  const [{ total }] = await db
    .select({ total: count() })
    .from(warnings)
    .where(and(eq(warnings.membershipId, membershipId), countsNow));
  return total;
}

async function answerAppeal(
  request: FastifyRequest<{ Params: WarningParams }>,
  accepted: boolean
) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  requireSomeReach(access);
  const body = parseObject(request.body);
  const answer = accepted
    ? optionalNullableString(body.answer, "answer", 1000)
    : requiredString(body.answer, "answer", 1, 1000);

  const member = await db.transaction(async (tx) => {
    const { warning, member } = await lockForDecision(tx, access, request.params.warningId);
    if (!hasOpenAppeal(warning)) throw conflict("There's no appeal waiting on this warning.");
    const now = new Date();
    await tx
      .update(warnings)
      .set({
        appealAnswer: answer ?? null,
        appealDecidedByAccountId: context.account.id,
        ...(accepted
          ? { appealAcceptedAt: now, withdrawnAt: now, withdrawnByAccountId: context.account.id }
          : { appealDeniedAt: now })
      })
      .where(eq(warnings.id, warning.id));
    await auditWarning(
      tx,
      context.account.id,
      accepted ? "warning.appeal_accepted" : "warning.appeal_denied",
      warning
    );
    return member;
  });

  notifyPerson(
    access.community,
    member.accountId,
    {
      title: accepted ? "Your appeal was accepted" : "Your appeal was turned down",
      text: [accepted ? "The warning no longer counts." : "The warning stays.", answer]
        .filter(Boolean)
        .join("\n\n"),
      path: "/standing"
    },
    request.log
  );
  return { ok: true };
}

// === who may see and do what ===============================================

const hasSomeReach = ({ subject }: CommunityAccess) => departmentsWith(subject, KEY).length > 0;

function requireSomeReach(access: CommunityAccess) {
  if (!hasSomeReach(access)) throw forbidden();
}

/** Staff read their own warnings the way any member does, without who gave them. */
function isOwnMatter(access: CommunityAccess, membershipId: string) {
  return membershipId === access.membership.id && !isCommunityOwner(access.subject);
}

/**
 * The warnings a member of staff may see. Department leads get the ones about their own
 * department, for as long as the person is in it. The community's own warnings and other
 * departments' stay hidden from them.
 */
function visibleTo(access: CommunityAccess) {
  const reach = departmentsWith(access.subject, KEY);
  return and(
    isCommunityOwner(access.subject) ? undefined : ne(warnings.membershipId, access.membership.id),
    reach === "all"
      ? undefined
      : and(
          inArray(warnings.departmentId, reach),
          exists(
            db
              .select({ one: sql`1` })
              .from(schema.memberDepartmentAssignments)
              .where(
                and(
                  eq(schema.memberDepartmentAssignments.membershipId, warnings.membershipId),
                  eq(schema.memberDepartmentAssignments.departmentId, warnings.departmentId),
                  isNull(schema.memberDepartmentAssignments.removedAt)
                )
              )
          )
        )
  );
}

/** Whether someone is in the caller's reach: anyone, or only people in their departments. */
async function reaches(
  tx: DbExecutor,
  access: CommunityAccess,
  membershipId: string,
  departmentId?: string
) {
  const reach = departmentsWith(access.subject, KEY);
  if (reach === "all" && !departmentId) return true;
  const within = departmentId ? (reach === "all" || reach.includes(departmentId) ? [departmentId] : []) : reach;
  const [assignment] = await tx
    .select({ id: schema.memberDepartmentAssignments.id })
    .from(schema.memberDepartmentAssignments)
    .innerJoin(
      schema.departments,
      and(
        eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id),
        isNull(schema.departments.archivedAt)
      )
    )
    .where(
      and(
        eq(schema.memberDepartmentAssignments.membershipId, membershipId),
        inArray(schema.departments.id, within as string[]),
        isNull(schema.memberDepartmentAssignments.removedAt)
      )
    )
    .limit(1);
  return Boolean(assignment);
}

async function assertMayWarn(
  tx: DbExecutor,
  access: CommunityAccess,
  member: Membership,
  departmentId: string | null
) {
  if (departmentId === null && !hasCommunityPermission(access.subject, KEY)) {
    throw forbidden("Choose the department this is about.");
  }
  if (departmentId && !(await reaches(tx, access, member.id, departmentId))) {
    throw forbidden("You can only warn people in a department you look after.");
  }
  await (await loadAuthority(tx, access, KEY, departmentId)).assertOutranks(member);
}

/** What the caller could warn each of these people about. People they can't warn are missing. */
async function loadSubjects(
  access: CommunityAccess,
  members: Pick<Membership, "id" | "accountId">[]
) {
  const others = members.filter(({ id }) => id !== access.membership.id);
  const reach = departmentsWith(access.subject, KEY);
  const assignments = await db
    .select({
      membershipId: schema.memberDepartmentAssignments.membershipId,
      departmentId: schema.departments.id
    })
    .from(schema.memberDepartmentAssignments)
    .innerJoin(
      schema.departments,
      eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id)
    )
    .where(
      and(
        inArray(
          schema.memberDepartmentAssignments.membershipId,
          others.map(({ id }) => id)
        ),
        isNull(schema.memberDepartmentAssignments.removedAt),
        isNull(schema.departments.archivedAt),
        reach === "all" ? undefined : inArray(schema.departments.id, reach)
      )
    );

  const inDepartment = new Map<string | null, Set<string>>();
  if (reach === "all") inDepartment.set(null, new Set(others.map(({ id }) => id)));
  for (const { membershipId, departmentId } of assignments) {
    const ids = inDepartment.get(departmentId) ?? new Set();
    inDepartment.set(departmentId, ids.add(membershipId));
  }

  const subjects = new Map<string, (string | null)[]>();
  for (const [departmentId, ids] of inDepartment) {
    const authority = await loadAuthority(db, access, KEY, departmentId);
    for (const id of await authority.outranked(others.filter((member) => ids.has(member.id)))) {
      subjects.set(id, [...(subjects.get(id) ?? []), departmentId]);
    }
  }
  return subjects;
}

/** The ids of the warnings the caller may decide about, out of ones they may see. */
async function manageable(
  access: CommunityAccess,
  rows: { warning: Warning; accountId: string }[]
) {
  const ids = new Set<string>();
  for (const departmentId of new Set(rows.map(({ warning }) => warning.departmentId))) {
    const about = rows.filter(({ warning }) => warning.departmentId === departmentId);
    const authority = await loadAuthority(db, access, KEY, departmentId);
    const below = await authority.outranked(
      about.map(({ warning, accountId }) => ({ id: warning.membershipId, accountId }))
    );
    for (const { warning } of about) if (below.has(warning.membershipId)) ids.add(warning.id);
  }
  return ids;
}

/** Lock a warning and its member, for someone who may decide about it. */
async function lockForDecision(tx: DbExecutor, access: CommunityAccess, ref: string) {
  const id = requireUuid(ref, "warningId");
  const found = await tx.query.warnings.findFirst({ where: eq(warnings.id, id) });
  if (!found) throw notFound("Warning was not found");
  if (isOwnMatter(access, found.membershipId)) {
    throw forbidden("You can't decide about your own warning.");
  }
  const member = await lockMembership(tx, found.membershipId);
  // Read after the lock: someone else may just have decided.
  const [warning] = await tx
    .select()
    .from(warnings)
    .where(and(eq(warnings.id, id), visibleTo(access)));
  if (!member || !warning) throw notFound("Warning was not found");
  await (await loadAuthority(tx, access, KEY, warning.departmentId)).assertOutranks(member);
  return { warning, member };
}

// === reading ===============================================================

const departmentColumns = {
  id: schema.departments.id,
  name: schema.departments.name,
  shortName: schema.departments.shortName,
  color: schema.departments.color,
  iconUrl: schema.departments.iconUrl
};

const hasOpenAppeal = (warning: Warning) =>
  Boolean(warning.appealedAt && !warning.appealAcceptedAt && !warning.appealDeniedAt);

function stateOf({ withdrawnAt, expiresAt }: Warning): OwnWarning["state"] {
  if (withdrawnAt) return "withdrawn";
  return expiresAt && expiresAt <= new Date() ? "expired" : "counts";
}

/** Safe to show the person it's about: nothing here says who gave it or decided on it. */
function describeWarning(
  warning: Warning,
  department: OwnWarning["department"],
  timeZone: string
): OwnWarning {
  return {
    id: warning.id,
    points: warning.points,
    reason: warning.reason,
    department,
    state: stateOf(warning),
    createdAt: warning.createdAt.toISOString(),
    expiresOn: warning.expiresAt && dayAt(new Date(warning.expiresAt.getTime() - 1), timeZone),
    appeal:
      warning.appeal !== null && warning.appealedAt
        ? {
            text: warning.appeal,
            sentAt: warning.appealedAt.toISOString(),
            outcome: warning.appealAcceptedAt
              ? "accepted"
              : warning.appealDeniedAt
                ? "denied"
                : "waiting",
            answer: warning.appealAnswer
          }
        : null
  };
}

async function loadForStaff(
  access: CommunityAccess,
  where: SQL | undefined,
  page: { limit?: number; offset?: number; oldestAppealFirst?: boolean } = {}
): Promise<StaffWarning[]> {
  const issuer = alias(platformAccounts, "issuer");
  const withdrawer = alias(platformAccounts, "withdrawer");
  const decider = alias(platformAccounts, "decider");
  const query = db
    .select({
      warning: warnings,
      department: departmentColumns,
      accountId: memberships.accountId,
      slug: memberships.slug,
      name: memberName,
      imageUrl: schema.user.image,
      givenBy: issuer.displayName,
      withdrawnBy: withdrawer.displayName,
      answeredBy: decider.displayName
    })
    .from(warnings)
    .innerJoin(memberships, eq(warnings.membershipId, memberships.id))
    .innerJoin(platformAccounts, eq(memberships.accountId, platformAccounts.id))
    .leftJoin(schema.user, eq(platformAccounts.userId, schema.user.id))
    .leftJoin(schema.departments, eq(warnings.departmentId, schema.departments.id))
    .leftJoin(issuer, eq(warnings.issuedByAccountId, issuer.id))
    .leftJoin(withdrawer, eq(warnings.withdrawnByAccountId, withdrawer.id))
    .leftJoin(decider, eq(warnings.appealDecidedByAccountId, decider.id))
    .where(where)
    .orderBy(page.oldestAppealFirst ? asc(warnings.appealedAt) : desc(warnings.createdAt), warnings.id)
    .offset(page.offset ?? 0);
  const rows = await (page.limit ? query.limit(page.limit) : query);
  if (rows.length === 0) return [];

  const [totals, mine] = await Promise.all([
    db
      .select({ id: warnings.membershipId, points: sum(warnings.points).mapWith(Number) })
      .from(warnings)
      .where(
        and(
          visibleTo(access),
          countsNow,
          inArray(warnings.membershipId, [...new Set(rows.map(({ warning }) => warning.membershipId))])
        )
      )
      .groupBy(warnings.membershipId),
    manageable(access, rows)
  ]);
  const pointsOf = new Map(totals.map(({ id, points }) => [id, points]));

  return rows.map(({ warning, department, slug, name, imageUrl, givenBy, withdrawnBy, answeredBy }) => ({
    ...describeWarning(warning, department, access.community.timezone),
    member: { id: warning.membershipId, slug, name, imageUrl },
    memberPoints: pointsOf.get(warning.membershipId) ?? 0,
    givenBy,
    withdrawnBy,
    answeredBy,
    canManage: mine.has(warning.id)
  }));
}

// === writing ===============================================================

function parseWarning(body: unknown, timeZone: string) {
  const value = parseObject(body);
  const { points } = value;
  if (!Number.isInteger(points) || (points as number) < 0 || (points as number) > MAX_POINTS) {
    throw validationError(`Points must be a whole number from 0 to ${MAX_POINTS}`);
  }
  return {
    membershipId: requireUuid(value.membershipId, "membershipId"),
    departmentId: value.departmentId === null ? null : requireUuid(value.departmentId, "departmentId"),
    points: points as number,
    reason: requiredString(value.reason, "reason", 1, 2000),
    expiresAt: value.expiresOn === null ? null : parseLastDay(value.expiresOn, timeZone)
  };
}

/** The moment a warning stops counting: the end of its last day. */
function parseLastDay(value: unknown, timeZone: string) {
  const day = requiredDay(value, "expiresOn");
  const today = dayAt(new Date(), timeZone);
  if (day < today) throw validationError("Choose today or a later day for it to run out");
  if (day > addDays(today, MAX_YEARS * 366)) {
    throw validationError(`A warning can count for ${MAX_YEARS} years at most, or never run out`);
  }
  return startOfDay(addDays(day, 1), timeZone);
}

const describePoints = (points: number) => (points === 1 ? "1 point" : `${points} points`);

async function auditWarning(
  tx: DbExecutor,
  actorAccountId: string,
  action:
    | "warning.issued"
    | "warning.withdrawn"
    | "warning.appealed"
    | "warning.appeal_accepted"
    | "warning.appeal_denied",
  warning: Warning,
  reason?: string
) {
  await writeAudit(tx, {
    actorAccountId,
    area: "member",
    action,
    objectType: "community_membership",
    objectId: warning.membershipId,
    reason,
    metadata: {
      warningId: warning.id,
      points: warning.points,
      ...(warning.departmentId ? { departmentId: warning.departmentId } : {})
    }
  });
}
