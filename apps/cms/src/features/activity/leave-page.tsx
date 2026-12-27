import {
  Card,
  CardTitle,
  EmptyState,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
  PersonAvatar,
  Stack
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { StaffLeaveRequest } from "@open8/types";

import { MemberLink } from "../../components/member-link";
import { useLeave } from "../../lib/activity";
import { useCommunityContext } from "../communities/community-layout";
import { MembersNav } from "../members/members-nav";
import { LeaveDialog } from "./leave-dialog";
import { AnswerLeave, CancelLeave, LeaveText } from "./leave-parts";

/** Who is away and who asked to be: requests to answer first. */
export function LeavePage() {
  const { viewer } = useCommunityContext();
  const query = useLeave({ enabled: viewer.canManageActivity });

  if (!viewer.canManageActivity) {
    return (
      <Forbidden
        requiredPermission="cms.activity.manage"
        description="You don't have permission to see everyone's leave. Your own is under Your standing."
      />
    );
  }
  const lists = query.data && [
    { title: "Waiting for an answer", requests: query.data.waiting },
    { title: "Now and coming up", requests: query.data.current },
    { title: "Past", requests: query.data.past }
  ].filter(({ requests }) => requests.length > 0);

  return (
    <Stack gap="lg">
      <PageHeader title="Leave" actions={<LeaveDialog who="choose" />} />
      <MembersNav view="leave" />

      {query.isPending ? (
        <LoadingState label="Loading leave…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : lists?.length === 0 ? (
        <EmptyState
          title="Nobody is on leave"
          description="Members ask for it under Your standing, and their requests show up here."
        />
      ) : (
        lists?.map(({ title, requests }) => (
          <Card key={title}>
            <CardTitle className="px-5 pb-3 pt-5">{title}</CardTitle>
            <ul className="divide-y divide-border border-t border-border">
              {requests.map((leave) => (
                <LeaveRow key={leave.id} leave={leave} today={query.data.today} />
              ))}
            </ul>
          </Card>
        ))
      )}
    </Stack>
  );
}

function LeaveRow({ leave, today }: { leave: StaffLeaveRequest; today: string }) {
  const { member, canManage } = leave;
  return (
    <li className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 gap-3">
        <PersonAvatar name={member.name} src={member.imageUrl} />
        <div className="min-w-0">
          <MemberLink slug={member.slug} className="break-words text-sm font-semibold">
            {member.name}
          </MemberLink>
          <LeaveText leave={leave} today={today} decidedBy={leave.decidedBy} listed />
        </div>
      </div>
      {canManage ? (
        <div className="pl-11 empty:hidden sm:pl-0">
          {leave.status === "pending" ? (
            <AnswerLeave leave={leave} name={member.name} />
          ) : (
            <CancelLeave leave={leave} today={today} name={member.name} />
          )}
        </div>
      ) : null}
    </li>
  );
}
