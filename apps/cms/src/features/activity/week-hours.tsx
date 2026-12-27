import { cn, DepartmentPlate, StatusIndicator } from "@open8/ui";
import type { DutyWeek } from "@open8/types";

import { formatMinutes } from "../../lib/format";

/** "LCPD 3h 20m of 4h, LCFD 1h of 2h on duty this week". */
export function weekInOneLine({ minutes, requirements }: DutyWeek): string {
  if (requirements.length === 0) return `${formatMinutes(minutes)} on duty this week`;
  const parts = requirements.map(({ department, ...requirement }) => {
    const done = `${formatMinutes(requirement.minutes)} of ${formatMinutes(requirement.neededMinutes)}`;
    if (requirements.length === 1) return done;
    return department ? `${department.shortName ?? department.name} ${done}` : `${done} in total`;
  });
  return `${parts.join(", ")} on duty this week`;
}

/**
 * What was done against what was asked, a line for each. Falling short is only marked once
 * the week is over; until then it says how much there is to go.
 */
export function WeekHours({ week, className }: { week: DutyWeek; className?: string }) {
  const { requirements, minutes, leaveDays, isCurrent } = week;
  // Duty that no line below accounts for.
  const elsewhere = requirements.length > 0 && requirements.every((entry) => entry.minutes < minutes);
  const leave =
    leaveDays === 7 ? "On leave" : leaveDays > 0 ? `${leaveDays} ${leaveDays === 1 ? "day" : "days"} on leave` : null;

  return (
    <div className={cn("grid gap-1 text-sm", className)}>
      {requirements.length === 0 ? <p>{formatMinutes(minutes)}</p> : null}
      {requirements.map(({ department, neededMinutes, ...requirement }) => {
        const short = neededMinutes - requirement.minutes;
        return (
          <div key={department?.id ?? "all"} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="tabular-nums">
              {formatMinutes(requirement.minutes)}{" "}
              <span className="text-muted-foreground">of {formatMinutes(neededMinutes)}</span>
            </span>
            {department ? (
              <DepartmentPlate department={department} />
            ) : requirements.length > 1 ? (
              <span className="text-muted-foreground">in total</span>
            ) : null}
            {short <= 0 ? null : isCurrent ? (
              <span className="text-muted-foreground">{formatMinutes(short)} to go</span>
            ) : (
              <StatusIndicator tone="away" label={`${formatMinutes(short)} short`} />
            )}
          </div>
        );
      })}
      {elsewhere ? <p className="text-muted-foreground">{formatMinutes(minutes)} with other duty</p> : null}
      {leave ? <p className="text-muted-foreground">{leave}</p> : null}
    </div>
  );
}
