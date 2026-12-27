import { useState } from "react";
import { Button, Card, CardTitle, ErrorState } from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { DutyWeek, LeaveRequest } from "@open8/types";

import type { MemberDetail } from "../../lib/api";
import { useMemberActivity } from "../../lib/activity";
import { formatDays } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";
import { CorrectHoursDialog, type HoursToCorrect } from "./correct-hours-dialog";
import { LeaveDialog } from "./leave-dialog";
import { AnswerLeave, CancelLeave, LeaveText } from "./leave-parts";
import { WeekHours } from "./week-hours";

const isEmpty = ({ minutes, requirements, leaveDays }: DutyWeek) =>
  minutes === 0 && requirements.length === 0 && leaveDays === 0;

/** This week and the ones before it, back to the last one with something to tell. */
export function WeeksList({ weeks, empty }: { weeks: DutyWeek[]; empty: string }) {
  const shown = weeks.filter((_, index) => weeks.slice(index).some((week) => !isEmpty(week)));
  if (shown.length === 0) {
    return <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-border border-t border-border text-sm">
      {shown.map((week) => (
        <li key={week.startsOn} className="flex flex-col gap-x-6 gap-y-0.5 px-5 py-2.5 sm:flex-row">
          <span className="w-32 shrink-0 text-muted-foreground">
            {week.isCurrent ? "This week" : formatDays(week.startsOn, week.endsOn)}
          </span>
          <WeekHours week={week} />
        </li>
      ))}
    </ul>
  );
}

/** One person's leave. `person` is left out on the reader's own page. */
export function LeaveList({
  leave,
  today,
  person,
  empty
}: {
  leave: LeaveRequest[];
  today: string;
  person?: { name: string; canManage: boolean };
  empty: string;
}) {
  if (leave.length === 0) {
    return <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-border border-t border-border">
      {leave.map((entry) => (
        <li key={entry.id} className="flex flex-col items-start justify-between gap-3 px-5 py-3 sm:flex-row sm:items-center">
          <LeaveText leave={entry} today={today} />
          {!person ? (
            <CancelLeave leave={entry} today={today} />
          ) : !person.canManage ? null : entry.status === "pending" ? (
            <AnswerLeave leave={entry} name={person.name} />
          ) : (
            <CancelLeave leave={entry} today={today} name={person.name} />
          )}
        </li>
      ))}
    </ul>
  );
}

/** Someone's hours and leave on their page, for staff who look after them. */
export function MemberActivityCards({ member, name }: { member: MemberDetail; name: string }) {
  const { viewer } = useCommunityContext();
  const query = useMemberActivity(member.id, { enabled: viewer.canManageActivity });
  const [correcting, setCorrecting] = useState<HoursToCorrect | null>(null);
  if (!viewer.canManageActivity) return null;
  if (query.isError) {
    return (
      <ErrorState title="Couldn't load their hours" description={errorMessage(query.error)} onRetry={() => query.refetch()} />
    );
  }
  if (!query.data) return null;
  const { weeks, leave, today, canManage } = query.data;

  return (
    <>
      <Card>
        <div className="flex items-center justify-between gap-4 px-5 pb-3 pt-5">
          <CardTitle>Hours</CardTitle>
          {canManage ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setCorrecting({ member: { id: member.id, name }, day: today })}
            >
              Correct hours
            </Button>
          ) : null}
        </div>
        <WeeksList weeks={weeks} empty="Not on duty in the last 8 weeks." />
      </Card>
      <Card>
        <div className="flex items-center justify-between gap-4 px-5 pb-3 pt-5">
          <CardTitle>Leave</CardTitle>
          {canManage ? <LeaveDialog who={{ id: member.id, name }} size="sm" /> : null}
        </div>
        <LeaveList leave={leave} today={today} person={{ name, canManage }} empty="Never been on leave." />
      </Card>
      <CorrectHoursDialog target={correcting} onClose={() => setCorrecting(null)} />
    </>
  );
}
