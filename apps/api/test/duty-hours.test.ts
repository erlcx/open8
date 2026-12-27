import { describe, expect, it } from "vitest";

import { countWeek, leaveUntil, sessionsByDay, weekOf, weeksUntil, type DutyRecord } from "../src/lib/duty-hours";

const utc = { timezone: "UTC", weekStartsOn: 1 };
const london = { timezone: "Europe/London", weekStartsOn: 1 };
const HOUR = 60;
const LATER = new Date("2030-01-01T00:00:00Z");

const record = (parts: Partial<DutyRecord> = {}): DutyRecord => ({
  joinedAt: new Date("2020-01-01T00:00:00Z"),
  sessions: [],
  adjustments: [],
  ranks: [],
  leave: [],
  ...parts
});
const session = (from: string, to: string | null, departmentId: string | null = "pd") => ({
  departmentId,
  from: new Date(from),
  to: to === null ? null : new Date(to)
});
const rank = (weeklyMinutes: number, departmentId: string | null = "pd", from = "2020-01-01", to?: string) => ({
  departmentId,
  weeklyMinutes,
  from: new Date(from),
  to: to ? new Date(to) : null
});

describe("a week", () => {
  it("starts on the day the community picked", () => {
    // 27 December 2026 is a Sunday.
    expect(weekOf("2026-12-27", utc)).toMatchObject({ startsOn: "2026-12-21", endsOn: "2026-12-27" });
    expect(weekOf("2026-12-28", utc).startsOn).toBe("2026-12-28");
    expect(weekOf("2026-12-27", { ...utc, weekStartsOn: 0 })).toMatchObject({
      startsOn: "2026-12-27",
      endsOn: "2027-01-02"
    });
    expect(weekOf("2026-12-27", { ...utc, weekStartsOn: 6 }).startsOn).toBe("2026-12-26");
  });

  it("is an hour shorter or longer when the clocks change", () => {
    const hours = (day: string, calendar = london) => {
      const { days } = weekOf(day, calendar);
      return (days[6].to - days[0].from) / 3_600_000;
    };
    expect(hours("2026-03-29")).toBe(167);
    expect(hours("2026-10-25")).toBe(169);
    expect(hours("2026-06-10")).toBe(168);
    // Clocks change at midnight in Chile, so that day has no 00:00.
    const chile = { timezone: "America/Santiago", weekStartsOn: 0 };
    expect(hours("2026-09-06", chile)).toBe(167);
    expect(weekOf("2026-09-06", chile).days[0].from).toBe(Date.parse("2026-09-06T04:00:00Z"));
  });

  it("follows on from the one before without a gap", () => {
    const weeks = weeksUntil("2026-11-04", 40, london);
    weeks.slice(1).forEach((week, index) => expect(week.days[6].to).toBe(weeks[index].days[0].from));
  });
});

describe("time on duty", () => {
  it("is split where a session crosses into the next week, on the community's clock", () => {
    // 22:00 to 02:00 in New York, over the midnight between Sunday and Monday.
    const calendar = { timezone: "America/New_York", weekStartsOn: 1 };
    const member = record({ sessions: [session("2026-12-21T03:00:00Z", "2026-12-21T08:00:00Z")] });
    expect(countWeek(member, weekOf("2026-12-20", calendar), LATER).minutes).toBe(2 * HOUR);
    expect(countWeek(member, weekOf("2026-12-21", calendar), LATER).minutes).toBe(3 * HOUR);
    expect(countWeek(member, weekOf("2026-12-28", calendar), LATER).minutes).toBe(0);
  });

  it("counts real time when the clocks change during a session", () => {
    // 00:00 to 04:00 on the wall, but the hour from 1 to 2 doesn't exist.
    const member = record({ sessions: [session("2026-03-29T00:00:00Z", "2026-03-29T03:00:00Z")] });
    expect(countWeek(member, weekOf("2026-03-29", london), LATER).minutes).toBe(3 * HOUR);
  });

  it("counts an open session up to now, and not beyond the week", () => {
    const member = record({ sessions: [session("2026-12-27T20:00:00Z", null)] });
    const week = weekOf("2026-12-27", utc);
    expect(countWeek(member, week, new Date("2026-12-27T21:30:00Z")).minutes).toBe(90);
    expect(countWeek(member, week, new Date("2026-12-28T05:00:00Z")).minutes).toBe(4 * HOUR);
    expect(countWeek(member, weekOf("2026-12-28", utc), new Date("2026-12-28T05:00:00Z")).minutes).toBe(5 * HOUR);
  });

  it("adds short sessions up before rounding", () => {
    const sessions = [1, 2, 3, 4].map((hour) =>
      session(`2026-12-22T0${hour}:00:00Z`, `2026-12-22T0${hour}:00:45Z`)
    );
    expect(countWeek(record({ sessions }), weekOf("2026-12-22", utc), LATER).minutes).toBe(3);
  });

  it("includes corrections on their own day, and never goes under nothing", () => {
    const adjustments = [
      { departmentId: "pd", day: "2026-12-21", minutes: 90 },
      { departmentId: "pd", day: "2026-12-27", minutes: -30 },
      { departmentId: "pd", day: "2026-12-28", minutes: -500 }
    ];
    const member = record({ adjustments });
    expect(countWeek(member, weekOf("2026-12-21", utc), LATER).minutes).toBe(HOUR);
    expect(countWeek(member, weekOf("2026-12-28", utc), LATER).minutes).toBe(0);
  });
});

describe("sessionsByDay", () => {
  const week = weekOf("2026-12-21", utc);
  const days = (from: string, to: string | null, now = LATER) =>
    sessionsByDay([session(from, to)], week, now).map(({ day, minutes, to }) => [day, minutes, to === null]);

  it("cuts a session at each midnight", () => {
    expect(days("2026-12-20T23:00:00Z", "2026-12-22T01:00:00Z")).toEqual([
      ["2026-12-21", 24 * HOUR, false],
      ["2026-12-22", HOUR, false]
    ]);
    expect(days("2026-12-21T23:00:00Z", "2026-12-22T00:00:00Z")).toEqual([["2026-12-21", HOUR, false]]);
  });

  it("only leaves the last piece of an open one open", () => {
    expect(days("2026-12-21T23:00:00Z", null, new Date("2026-12-22T00:30:00Z"))).toEqual([
      ["2026-12-21", HOUR, false],
      ["2026-12-22", 30, true]
    ]);
  });
});

describe("what's asked", () => {
  const week = weekOf("2026-12-21", utc);

  it("is met in the rank's department, or anywhere for a community rank", () => {
    const member = record({
      sessions: [
        session("2026-12-22T10:00:00Z", "2026-12-22T13:00:00Z", "pd"),
        session("2026-12-23T10:00:00Z", "2026-12-23T12:00:00Z", "fd"),
        session("2026-12-24T10:00:00Z", "2026-12-24T11:00:00Z", null)
      ],
      ranks: [rank(4 * HOUR, "pd"), rank(6 * HOUR, null)]
    });
    expect(countWeek(member, week, LATER)).toMatchObject({
      minutes: 6 * HOUR,
      behind: true,
      requirements: [
        { departmentId: "pd", minutes: 3 * HOUR, neededMinutes: 4 * HOUR },
        { departmentId: null, minutes: 6 * HOUR, neededMinutes: 6 * HOUR }
      ]
    });
    // Someone who only runs the fire department sees nothing of the rest.
    expect(countWeek(member, week, LATER, ["fd"])).toEqual({
      minutes: 2 * HOUR,
      requirements: [],
      leaveDays: 0,
      behind: false
    });
  });

  const asked = (parts: Partial<DutyRecord>) =>
    countWeek(record({ ranks: [rank(7 * HOUR)], ...parts }), week, LATER).requirements[0]?.neededMinutes ?? 0;

  it("leaves out days on leave", () => {
    expect(asked({ leave: [{ startsOn: "2026-12-24", endsOn: "2027-01-10" }] })).toBe(3 * HOUR);
    expect(asked({ leave: [{ startsOn: "2026-12-01", endsOn: "2026-12-21" }] })).toBe(6 * HOUR);
    expect(asked({ leave: [{ startsOn: "2026-12-21", endsOn: "2026-12-27" }] })).toBe(0);
    expect(asked({ leave: [{ startsOn: "2026-12-28", endsOn: "2026-12-30" }] })).toBe(7 * HOUR);
    expect(
      countWeek(
        record({ ranks: [rank(HOUR)], leave: [{ startsOn: "2026-12-20", endsOn: "2026-12-28" }] }),
        week,
        LATER
      )
    ).toMatchObject({ leaveDays: 7, behind: false, requirements: [] });
  });

  it("leaves out the days before they joined, on the community's clock", () => {
    expect(asked({ joinedAt: new Date("2026-12-24T15:00:00Z") })).toBe(4 * HOUR);
    expect(asked({ joinedAt: new Date("2026-12-28T00:00:00Z") })).toBe(0);
    const newYork = weekOf("2026-12-21", { timezone: "America/New_York", weekStartsOn: 1 });
    // Still the evening of the 23rd there.
    const joined = record({ ranks: [rank(7 * HOUR)], joinedAt: new Date("2026-12-24T03:00:00Z") });
    expect(countWeek(joined, newYork, LATER).requirements[0].neededMinutes).toBe(5 * HOUR);
  });

  it("follows a change of rank from the day it happened", () => {
    const ranks = [
      rank(7 * HOUR, "pd", "2020-01-01", "2026-12-24T12:00:00Z"),
      rank(14 * HOUR, "pd", "2026-12-24T12:00:00Z")
    ];
    // Three days of the old rank, four of the new.
    expect(asked({ ranks })).toBe(11 * HOUR);
    expect(asked({ ranks: ranks.slice(0, 1) })).toBe(3 * HOUR);
  });
});

describe("leaveUntil", () => {
  const leave = [
    { startsOn: "2027-01-05", endsOn: "2027-01-08" },
    { startsOn: "2026-12-20", endsOn: "2027-01-04" },
    { startsOn: "2027-01-10", endsOn: "2027-01-12" }
  ];
  it("includes the first and last day, and leave that follows on", () => {
    expect(leaveUntil(leave, "2026-12-19")).toBeNull();
    expect(leaveUntil(leave, "2026-12-20")).toBe("2027-01-08");
    expect(leaveUntil(leave, "2027-01-08")).toBe("2027-01-08");
    expect(leaveUntil(leave, "2027-01-09")).toBeNull();
    expect(leaveUntil(leave, "2027-01-10")).toBe("2027-01-12");
  });
});
