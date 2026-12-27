import { Card, CardTitle, ErrorState, LoadingState, PageHeader, Stack } from "@open8/ui";
import { BackLink } from "@open8/app-shell";
import { errorMessage } from "@open8/api-client";

import { useMyActivity } from "../../lib/activity";
import { formatDay } from "../../lib/format";
import { LeaveList, WeeksList } from "../activity/activity-cards";
import { LeaveDialog } from "../activity/leave-dialog";
import { OwnWarnings } from "../warnings/own-warnings";

/** What the community has about the reader: their hours, their leave and their warnings. */
export function StandingPage() {
  const query = useMyActivity();
  const until = query.data?.onLeaveUntil;

  return (
    <Stack gap="lg" className="max-w-3xl">
      <PageHeader
        breadcrumb={<BackLink to="/">Home</BackLink>}
        title="Your standing"
        description={until ? `You're on leave until ${formatDay(until)}.` : undefined}
      />
      {query.isPending ? (
        <LoadingState label="Loading your hours…" />
      ) : query.isError ? (
        <ErrorState
          title="Couldn't load your hours"
          description={errorMessage(query.error)}
          onRetry={() => query.refetch()}
        />
      ) : (
        <>
          <Card>
            <CardTitle className="px-5 pb-3 pt-5">Hours</CardTitle>
            <WeeksList
              weeks={query.data.weeks}
              empty="No hours are asked of you, and you haven't been on duty in the last 8 weeks."
            />
          </Card>
          <Card>
            <div className="flex items-center justify-between gap-4 px-5 pb-3 pt-5">
              <CardTitle>Leave</CardTitle>
              <LeaveDialog who="me" size="sm" />
            </div>
            <LeaveList
              leave={query.data.leave}
              today={query.data.today}
              empty="Going away for a while? Ask for leave and staff will know."
            />
          </Card>
        </>
      )}
      <OwnWarnings />
    </Stack>
  );
}
