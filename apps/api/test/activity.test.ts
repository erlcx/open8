import type { PermissionKey } from "@open8/permissions";
import { db, schema } from "@open8/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addDays, dayAt, startOfDay } from "../src/lib/days";
import { startApi, type TestApi } from "./harness";
import { createWorld, type World } from "./world";

type Method = "GET" | "POST" | "PATCH" | "DELETE";

let api: TestApi;
let world: World;
const today = dayAt(new Date(), "UTC");
const day = (offset: number) => addDays(today, offset);

const send = (user: string, method: Method, path: string, body?: object) =>
  api.call(user, method, `/v1${path}`, body ?? (method === "GET" ? undefined : {}));
const status = async (...args: Parameters<typeof send>) => (await send(...args)).status;
const must = (user: string, method: Method, path: string, body?: object) =>
  api.must(user, method, `/v1${path}`, body ?? (method === "GET" ? undefined : {}));

let ranksMade = 0;
async function hire(
  name: string,
  departmentId: string | null,
  rank: { permissions?: PermissionKey[]; position?: number; weeklyMinutes?: number } = {}
): Promise<string> {
  await api.signUp(name);
  const { added } = await must("owner", "POST", "/members/add", { robloxUsernames: [name] });
  const id = added[0].membershipId;
  if (departmentId) await must("owner", "POST", `/departments/${departmentId}/members/${id}`);
  const created = await must("owner", "POST", "/ranks", {
    name: `Rank ${++ranksMade}`,
    permissions: [],
    ...(departmentId ? { departmentId } : {}),
    ...rank
  });
  await must("owner", "POST", `/ranks/${created.rank.id}/members/${id}`);
  // They've been here a while.
  const long = new Date(Date.now() - 60 * 24 * 3_600_000);
  await db.update(schema.communityMemberships).set({ joinedAt: long }).where(eq(schema.communityMemberships.id, id));
  await db
    .update(schema.memberRankAssignments)
    .set({ assignedAt: long })
    .where(eq(schema.memberRankAssignments.membershipId, id));
  await db
    .update(schema.rankHours)
    .set({ since: long })
    .where(eq(schema.rankHours.rankId, created.rank.id));
  return id;
}

const onDuty = (membershipId: string, departmentId: string, date: string, minutes: number) => {
  const from = startOfDay(date, "UTC").getTime();
  return db.insert(schema.cadUnits).values({
    membershipId,
    departmentId,
    onDutyAt: new Date(from),
    offDutyAt: new Date(from + minutes * 60_000)
  });
};

let patrolman: string;
let firefighter: string;
let both: string;
let boss: string;
let senior: string;
const manage: PermissionKey[] = ["cms.activity.manage"];

beforeAll(async () => {
  api = await startApi();
  world = await createWorld(api);
  boss = await hire("boss", world.patrol.id, { permissions: manage, position: 1 });
  patrolman = await hire("patrolman", world.patrol.id, { position: 20, weeklyMinutes: 120 });
  firefighter = await hire("firefighter", world.fire.id, { position: 20, weeklyMinutes: 60 });
  both = await hire("both", world.fire.id, { position: 21, weeklyMinutes: 60 });
  await must("owner", "POST", `/departments/${world.patrol.id}/members/${both}`);
  senior = await hire("senior", world.fire.id);
  const { rank } = await must("owner", "POST", "/ranks", { name: "Director", permissions: [], position: 40 });
  await must("owner", "POST", `/ranks/${rank.id}/members/${senior}`);
  await hire("staffer", null, { permissions: manage, position: 50 });
});

afterAll(() => api?.stop());

it("judges past weeks by what the rank asked then", async () => {
  const id = await hire("veteran", world.fire.id, { position: 22, weeklyMinutes: 60 });
  const { rankId } = (await db.query.memberRankAssignments.findFirst({
    where: eq(schema.memberRankAssignments.membershipId, id)
  }))!;
  await must("owner", "PATCH", `/ranks/${rankId}`, { weeklyMinutes: 600 });
  const needed = async (date: string) => (await week("owner", id, date)).week.requirements[0]?.neededMinutes;
  expect(await needed(day(-14))).toBe(60);
  expect(await needed(day(0))).toBeGreaterThan(60);
});

const lastWeek = day(-7);
const week = async (user: string, id: string, date = lastWeek) =>
  (await must(user, "GET", `/hours?week=${date}`)).members.find(
    (row: { member: { id: string } }) => row.member.id === id
  );

describe("hours", () => {
  it("adds up duty and corrections against what the rank asks", async () => {
    await onDuty(patrolman, world.patrol.id, lastWeek, 90);
    expect((await week("owner", patrolman)).week).toMatchObject({
      minutes: 90,
      behind: true,
      isCurrent: false,
      requirements: [{ minutes: 90, neededMinutes: 120, department: { id: world.patrol.id } }]
    });

    const correction = {
      day: lastWeek,
      minutes: 30,
      reason: "Forgot to go on duty",
      departmentId: world.patrol.id
    };
    await must("boss", "POST", `/members/${patrolman}/hours`, correction);
    expect((await week("owner", patrolman)).week).toMatchObject({ minutes: 120, behind: false });

    const own = await must("patrolman", "GET", "/my-activity");
    expect(own.weeks[1]).toMatchObject({ minutes: 120, behind: false });

    const parts = await must("boss", "GET", `/members/${patrolman}/hours/${lastWeek}`);
    expect(parts.sessions).toMatchObject([{ day: lastWeek, minutes: 90 }]);
    expect(parts.corrections).toMatchObject([{ minutes: 30, reason: correction.reason, by: "boss" }]);

    const { entries } = await must("owner", "GET", "/audit-logs?limit=100");
    expect(entries).toContainEqual(
      expect.objectContaining({ action: "hours.adjusted", objectId: patrolman, reason: correction.reason })
    );
  });

  it("won't take off more than there is, or add more than a day holds", async () => {
    const correct = (minutes: unknown, more: object = {}) =>
      status("owner", "POST", `/members/${patrolman}/hours`, {
        day: lastWeek,
        minutes,
        reason: "Fix",
        departmentId: world.patrol.id,
        ...more
      });
    expect(await correct(-121)).toBe(409);
    expect(await correct(1400)).toBe(409);
    expect(await correct(0)).toBe(400);
    expect(await correct(1.5)).toBe(400);
    expect(await correct(1441)).toBe(400);
    expect(await correct(10, { day: day(1) })).toBe(400);
    expect(await correct(10, { day: "2026-02-30" })).toBe(400);
    expect(await correct(10, { reason: " " })).toBe(400);
    expect(await correct(10, { departmentId: world.fire.id })).toBe(423);
    expect((await week("owner", patrolman)).week.minutes).toBe(120);
  });

  it("shows department leads only their own people and department", async () => {
    await onDuty(both, world.fire.id, lastWeek, 45);
    await onDuty(both, world.patrol.id, day(-6), 15);
    const ids = (await must("boss", "GET", `/hours?week=${lastWeek}`)).members.map((row: any) => row.member.id);
    expect(ids).toEqual(expect.arrayContaining([patrolman, both, boss]));
    expect(ids).not.toContain(firefighter);
    const row = await week("boss", both);
    expect(row.week.requirements).toEqual([]);
    expect(row.departments.map((entry: { id: string }) => entry.id)).toEqual([world.patrol.id]);
    const parts = await must("boss", "GET", `/members/${both}/hours/${lastWeek}`);
    expect(parts.sessions.every((entry: any) => entry.department.id === world.patrol.id)).toBe(true);

    for (const path of ["activity", `hours/${lastWeek}`]) {
      expect(await status("boss", "GET", `/members/${firefighter}/${path}`), path).toBe(403);
      expect(await status("patrolman", "GET", `/members/${both}/${path}`), path).toBe(403);
    }
    expect(await status("patrolman", "GET", "/hours")).toBe(403);
    expect(await status("owner", "GET", `/hours?week=${day(8)}`)).toBe(400);
  });

  it("can only be corrected for people below you, in departments you look after", async () => {
    const correct = (user: string, id: string, departmentId = world.patrol.id) =>
      status(user, "POST", `/members/${id}/hours`, { day: lastWeek, minutes: 5, reason: "Fix", departmentId });
    expect(await correct("patrolman", both)).toBe(403);
    expect(await correct("boss", boss)).toBe(403);
    expect(await correct("boss", firefighter, world.fire.id)).toBe(403);
    expect(await correct("boss", both, world.fire.id)).toBe(403);
    expect(await correct("boss", both)).toBe(200);
    // Chief is the first rank of the department.
    expect(await correct("boss", world.memberIds.lead)).toBe(403);
    expect(await correct("staffer", firefighter, world.fire.id)).toBe(200);
    expect(await correct("staffer", senior, world.fire.id)).toBe(403);
    expect(await correct("staffer", world.memberIds.banned)).not.toBe(200);
  });

  it("shows on Home only when there's something to show", async () => {
    expect(await must("member", "GET", "/home")).toMatchObject({ week: null, onLeaveUntil: null });
    expect((await must("patrolman", "GET", "/home")).week.requirements).toHaveLength(1);
  });
});

describe("weekly hours of a rank", () => {
  it("can be set and cleared, but not on a built-in rank", async () => {
    const set = (id: string, weeklyMinutes: unknown) =>
      send("owner", "PATCH", `/ranks/${id}`, { weeklyMinutes });
    const { officer } = world.rankIds;
    expect((await set(officer, 180)).body.rank.weeklyMinutes).toBe(180);
    expect((await set(officer, null)).body.rank.weeklyMinutes).toBeNull();
    expect((await set(officer, 0)).status).toBe(400);
    expect((await set(officer, 10081)).status).toBe(400);
    const { ranks } = await must("owner", "GET", "/ranks");
    const everyone = ranks.find((rank: { systemKey: string }) => rank.systemKey === "everyone");
    expect((await set(everyone.id, 60)).status).not.toBe(200);
  });

  it("follows the community's first day of the week", async () => {
    expect(await status("owner", "PATCH", "/community", { weekStartsOn: 7 })).toBe(400);
    await must("owner", "PATCH", "/community", { weekStartsOn: 6 });
    const { startsOn } = await must("owner", "GET", "/hours?week=2026-12-23");
    expect(startsOn).toBe("2026-12-19");
    await must("owner", "PATCH", "/community", { weekStartsOn: 1 });
  });
});

describe("leave", () => {
  const ask = (user: string, from: number, to: number, reason = "Exams") =>
    send(user, "POST", "/leave", { startsOn: day(from), endsOn: day(to), reason });
  const requested = async (user: string, from: number, to: number) =>
    (await must(user, "POST", "/leave", { startsOn: day(from), endsOn: day(to), reason: "Exams" })).leave.id;
  const mine = async (user: string) => (await must(user, "GET", "/my-activity")) as any;

  it("is asked for, approved, and shown while it lasts", async () => {
    const id = await requested("patrolman", 0, 3);
    expect((await mine("patrolman")).onLeaveUntil).toBeNull();
    expect((await must("boss", "GET", "/home")).leaveWaiting).toBe(1);
    expect((await must("owner", "GET", "/leave")).waiting).toMatchObject([
      { id, reason: "Exams", canManage: true, member: { id: patrolman } }
    ]);

    await must("boss", "POST", `/leave/${id}/approve`, { answer: "Good luck" });
    const own = await mine("patrolman");
    expect(own).toMatchObject({ onLeaveUntil: day(3), leave: [{ status: "approved", answer: "Good luck" }] });
    expect(JSON.stringify(own)).not.toContain("boss");
    expect(await status("owner", "POST", `/leave/${id}/deny`)).toBe(409);

    const { members } = await must("owner", "GET", "/members");
    const until = (list: any[], id: string) => list.find((entry) => entry.id === id).onLeaveUntil;
    expect(until(members, patrolman)).toBe(day(3));
    expect(until(members, firefighter)).toBeNull();
    expect((await must("owner", "GET", `/members/${patrolman}`)).member.onLeaveUntil).toBe(day(3));
    const { department } = await must("owner", "GET", `/departments/${world.patrol.id}`);
    expect(
      department.members.find((entry: any) => entry.membership.id === patrolman).onLeaveUntil
    ).toBe(day(3));

    const { entries } = await must("owner", "GET", "/audit-logs?limit=100");
    const logged = entries.filter((entry: any) => entry.action.startsWith("leave."));
    expect(logged.map((entry: any) => entry.action)).toEqual(["leave.approved", "leave.requested"]);
    expect(JSON.stringify(logged)).not.toContain("Exams");
  });

  it("can't overlap, run backwards, start in the past or last forever", async () => {
    expect((await ask("patrolman", 3, 5)).status).toBe(409);
    expect((await ask("patrolman", -1, 5)).status).toBe(400);
    expect((await ask("patrolman", 6, 5)).status).toBe(400);
    expect((await ask("patrolman", 10, 400)).status).toBe(400);
    expect((await ask("patrolman", 10, 11, "")).status).toBe(400);
    expect((await ask("patrolman", 4, 5)).status).toBe(200);
    const twice = await Promise.all([ask("patrolman", 20, 25), ask("patrolman", 22, 23)]);
    expect(twice.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it("is only decided by someone above them, in reach", async () => {
    const own = await requested("boss", 1, 2);
    expect(await status("boss", "POST", `/leave/${own}/approve`)).toBe(403);
    expect((await must("boss", "GET", "/leave")).waiting.find((entry: any) => entry.id === own).canManage).toBe(false);
    const fire = await requested("firefighter", 1, 2);
    expect((await must("boss", "GET", "/leave")).waiting.map((entry: any) => entry.id)).not.toContain(fire);
    for (const user of ["boss", "patrolman", "lead"]) {
      expect(await status(user, "POST", `/leave/${fire}/approve`), user).toBe(403);
    }
    expect(await status("patrolman", "POST", `/leave/${fire}/cancel`)).toBe(404);
    expect(await status("boss", "POST", `/members/${firefighter}/leave`, {
      startsOn: day(5), endsOn: day(6), reason: "Away"
    })).toBe(403);
    await must("staffer", "POST", `/leave/${fire}/deny`, { answer: "We're short that week" });
    expect((await mine("firefighter")).leave[0]).toMatchObject({ status: "denied", answer: "We're short that week" });
    // A denied request doesn't block another.
    expect((await ask("firefighter", 1, 2)).status).toBe(200);
  });

  it("can be decided by the owner about themselves", async () => {
    const id = await requested("owner", 1, 2);
    expect(await status("owner", "POST", `/leave/${id}/approve`)).toBe(200);
  });

  it("disappears when taken back, and ends yesterday once it has begun", async () => {
    const id = await requested("both", 1, 2);
    expect(await status("owner", "POST", `/leave/${id}/cancel`)).toBe(409);
    await must("both", "POST", `/leave/${id}/cancel`);
    expect((await mine("both")).leave).toEqual([]);
    expect(await status("both", "POST", `/leave/${id}/cancel`)).toBe(409);

    const { leave } = await must("staffer", "POST", `/members/${both}/leave`, {
      startsOn: day(-14),
      endsOn: day(5),
      reason: "Told us on Discord"
    });
    // Away all of last week, so nothing was asked of them.
    expect((await week("owner", both)).week).toMatchObject({ leaveDays: 7, behind: false, requirements: [] });
    await must("both", "POST", `/leave/${leave.id}/cancel`);
    expect(await mine("both")).toMatchObject({
      onLeaveUntil: null,
      leave: [{ status: "approved", startsOn: day(-14), endsOn: day(-1) }]
    });
    expect(await status("both", "POST", `/leave/${leave.id}/cancel`)).toBe(409);
    expect((await must("owner", "GET", "/leave")).past.map((entry: any) => entry.id)).toContain(leave.id);
  });
});

it("tells staff no more about their own hours and leave than anyone else", async () => {
  await must("owner", "POST", `/members/${boss}/hours`, {
    day: day(-7),
    minutes: 5,
    reason: "Between staff",
    departmentId: world.patrol.id
  });
  const [own] = (await must("boss", "GET", `/members/${boss}/hours/${day(-7)}`)).corrections;
  expect(own).toMatchObject({ minutes: 5, reason: null, by: null });
  expect(await status("owner", "GET", `/members/${boss}/hours/9999-12-31`)).toBe(400);

  await must("owner", "POST", `/members/${boss}/leave`, {
    startsOn: day(30),
    endsOn: day(31),
    reason: "Away"
  });
  const { current } = await must("boss", "GET", "/leave");
  expect(current.find((leave: { member: { id: string } }) => leave.member.id === boss).decidedBy).toBeNull();
});
