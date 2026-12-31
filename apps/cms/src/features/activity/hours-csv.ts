import type { DepartmentMark, DutyWeek, HoursWeek } from "@open8/types";

import type { CsvCell } from "../../lib/csv";
import { formatMinutes } from "../../lib/format";

type Posting = HoursWeek["members"][number]["departments"][number];

/** A week's hours as a spreadsheet, a row for each person in the order given. */
export function hoursCsv(week: Pick<HoursWeek, "startsOn" | "endsOn">, members: HoursWeek["members"]): CsvCell[][] {
  return [
    ["Name", "Departments", "Ranks", "Status", "Total hours", "Progress", "Days on leave", "Week"],
    ...members.map(({ member, departments, week: duty }) => [
      member.name,
      departments.map(shortName).join(", "),
      ranks(departments),
      status(duty),
      toHours(duty.minutes),
      duty.requirements.map(progress).join(", "),
      duty.leaveDays || "",
      `${week.startsOn} to ${week.endsOn}`
    ])
  ];
}

/** "Officer", or "Officer (LCPD), Firefighter (LCFD)" for someone in several departments. */
function ranks(departments: Posting[]): string {
  return departments
    .map((posting) => {
      const rank = posting.rank?.name ?? "No rank";
      return departments.length === 1 ? rank : `${rank} (${shortName(posting)})`;
    })
    .join(", ");
}

/** "LCPD 1h 39m of 3h", or "Total 1h 39m of 3h" when any duty counts. */
function progress({ department, minutes, neededMinutes }: DutyWeek["requirements"][number]): string {
  return `${department ? shortName(department) : "Total"} ${formatMinutes(minutes)} of ${formatMinutes(neededMinutes)}`;
}

/** Empty for someone whose ranks don't ask for hours. */
function status({ requirements, behind, isCurrent, leaveDays }: DutyWeek): string {
  if (leaveDays === 7) return "On leave";
  if (requirements.length === 0) return "";
  if (!behind) return "Done";
  return isCurrent ? "Not there yet" : "Behind";
}

const shortName = (department: DepartmentMark) => department.shortName ?? department.name;

/** A number spreadsheets can add up: 99 minutes is 1.65. */
const toHours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;
