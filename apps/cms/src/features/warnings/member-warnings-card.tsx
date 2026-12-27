import { Card, CardTitle, DepartmentPlate, ErrorState } from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import type { MemberDetail } from "../../lib/api";
import { useMemberWarnings } from "../../lib/warnings";
import { useCommunityContext } from "../communities/community-layout";
import { GiveWarningDialog } from "./give-warning-dialog";
import { PointTotal, WarningActions, WarningText } from "./warning-parts";

/** Someone's warnings, on their member page, for staff who may see them. */
export function MemberWarningsCard({ member }: { member: MemberDetail }) {
  const { viewer } = useCommunityContext();
  const isSelf = member.accountId === viewer.accountId;
  const query = useMemberWarnings(member.id, {
    enabled: viewer.canManageWarnings && (!isSelf || viewer.isOwner)
  });

  if (query.isError && !isForbidden(query.error)) {
    return (
      <ErrorState
        title="Couldn't load the warnings"
        description={errorMessage(query.error)}
        onRetry={() => query.refetch()}
      />
    );
  }
  if (!query.data) return null;
  const { warnings, points, pointLimit, canGive } = query.data;
  if (warnings.length === 0 && !canGive) return null;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pb-3 pt-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <CardTitle>Warnings</CardTitle>
          {points > 0 ? <PointTotal points={points} limit={pointLimit} /> : null}
        </div>
        {canGive ? <GiveWarningDialog member={{ id: member.id, name: member.displayName ?? member.account.displayName }} /> : null}
      </div>
      {warnings.length === 0 ? (
        <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">No warnings.</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {warnings.map((warning) => (
            <li key={warning.id} className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row">
              <div className="grid min-w-0 gap-1.5">
                {warning.department ? (
                  <DepartmentPlate department={warning.department} className="justify-self-start" />
                ) : null}
                <WarningText warning={warning} staff={warning} />
              </div>
              <WarningActions warning={warning} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
