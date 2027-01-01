import { expect, it } from "vitest";
import type { DutyWeek, HoursWeek } from "@open8/types";

import { hoursCsv } from "./hours-csv";

const days = { startsOn: "2026-12-21", endsOn: "2026-12-27" };
const mark = (shortName: string | null, name: string) => ({ id: name, name, shortName, color: "#2b4ea8", iconUrl: null });
const police = mark("LCPD", "Liberty Police Department");
const fire = mark(null, "Fire & EMS");

function person(week: Partial<DutyWeek>, departments: HoursWeek["members"][number]["departments"] = []) {
  return {
    member: { id: "1", slug: "rosa", name: "Rosa Lindgren", imageUrl: null },
    departments,
    week: { ...days, isCurrent: false, minutes: 0, requirements: [], leaveDays: 0, behind: false, ...week },
    onLeaveUntil: null,
    canManage: true
  };
}

const row = (week: Partial<DutyWeek>) => hoursCsv(days, [person(week)])[1];

it("puts someone in two departments on one row", () => {
  const rows = hoursCsv(days, [
    person(
      {
        minutes: 99,
        behind: true,
        requirements: [
          { department: police, minutes: 99, neededMinutes: 180 },
          { department: fire, minutes: 0, neededMinutes: 90 }
        ]
      },
      [
        { ...police, callsign: "1A-04", rank: { name: "Officer" } },
        { ...fire, callsign: null, rank: null }
      ]
    )
  ]);
  expect(rows).toHaveLength(2);
  expect(rows[1]).toEqual([
    "Rosa Lindgren",
    "LCPD, Fire & EMS",
    "Officer (LCPD), No rank (Fire & EMS)",
    "Behind",
    1.65,
    "LCPD 1h 39m of 3h, Fire & EMS 0m of 1h 30m",
    "",
    "2026-12-21 to 2026-12-27"
  ]);
});

it("names the department of a rank only when there are several", () => {
  const rows = hoursCsv(days, [person({}, [{ ...police, callsign: null, rank: { name: "Officer" } }])]);
  expect(rows[1].slice(1, 3)).toEqual(["LCPD", "Officer"]);
});

it("says where someone stands", () => {
  const requirements = [{ department: null, minutes: 60, neededMinutes: 120 }];
  expect(row({ requirements, minutes: 60, behind: true }).slice(3, 6)).toEqual(["Behind", 1, "Total 1h of 2h"]);
  expect(row({ requirements, behind: true, isCurrent: true })[3]).toBe("Not there yet");
  expect(row({ requirements })[3]).toBe("Done");
  const away = row({ requirements, leaveDays: 7 });
  expect([away[3], away[6]]).toEqual(["On leave", 7]);
  expect(row({}).slice(3, 7)).toEqual(["", 0, "", ""]);
});
