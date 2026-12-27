import { Link } from "react-router-dom";
import {
  Button,
  Card,
  CardTitle,
  DepartmentPlate,
  EmptyState,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
  PersonAvatar,
  Stack
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { StaffWarning } from "@open8/types";

import { useWarnings } from "../../lib/warnings";
import { useCommunityContext } from "../communities/community-layout";
import { MembersNav } from "../members/members-nav";
import { GiveWarningDialog } from "./give-warning-dialog";
import { PointTotal, WarningActions, WarningText } from "./warning-parts";

/** The warnings staff may see: appeals to answer first, then the latest. */
export function WarningsPage() {
  const { viewer } = useCommunityContext();
  const query = useWarnings({ enabled: viewer.canManageWarnings });

  if (!viewer.canManageWarnings) {
    return (
      <Forbidden
        requiredPermission="cms.warnings.manage"
        description="You don't have permission to see warnings. Your own are under Your standing."
      />
    );
  }

  const [first] = query.data?.pages ?? [];
  const appeals = first?.appeals ?? [];
  const latest = query.data?.pages.flatMap(({ warnings }) => warnings) ?? [];

  return (
    <Stack gap="lg">
      <PageHeader
        title="Warnings"
        count={first && first.total + appeals.length}
        actions={<GiveWarningDialog />}
      />
      <MembersNav view="warnings" />

      {query.isPending ? (
        <LoadingState label="Loading warnings…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : appeals.length + latest.length === 0 ? (
        <EmptyState title="No warnings" />
      ) : (
        <>
          {appeals.length > 0 ? (
            <WarningList title="Appeals to answer" warnings={appeals} pointLimit={first.pointLimit} />
          ) : null}
          {latest.length > 0 ? (
            <WarningList
              title={appeals.length > 0 ? "Latest" : undefined}
              warnings={latest}
              pointLimit={first.pointLimit}
            />
          ) : null}
          {query.hasNextPage ? (
            <Button
              variant="secondary"
              className="self-start"
              loading={query.isFetchingNextPage}
              onClick={() => query.fetchNextPage()}
            >
              Show more
            </Button>
          ) : null}
        </>
      )}
    </Stack>
  );
}

function WarningList({
  title,
  warnings,
  pointLimit
}: {
  title?: string;
  warnings: StaffWarning[];
  pointLimit: number | null;
}) {
  return (
    <Card>
      {title ? <CardTitle className="px-5 pb-3 pt-5">{title}</CardTitle> : null}
      <ul className={title ? "divide-y divide-border border-t border-border" : "divide-y divide-border"}>
        {warnings.map((warning) => (
          <li key={warning.id} className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row">
            <div className="flex min-w-0 gap-3">
              <PersonAvatar name={warning.member.name} src={warning.member.imageUrl} />
              <div className="grid min-w-0 gap-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <MemberName {...warning.member} />
                  {warning.department ? <DepartmentPlate department={warning.department} /> : null}
                  {warning.state === "counts" && pointLimit !== null && warning.memberPoints >= pointLimit ? (
                    <PointTotal points={warning.memberPoints} limit={pointLimit} />
                  ) : null}
                </div>
                <WarningText warning={warning} staff={warning} />
              </div>
            </div>
            <div className="pl-11 sm:pl-0">
              <WarningActions warning={warning} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MemberName({ slug, name }: StaffWarning["member"]) {
  const { viewer } = useCommunityContext();
  const className = "break-words text-sm font-semibold";
  // Someone who looks after one department may see its warnings, but not the member pages.
  if (!viewer.canReadMembers) return <span className={className}>{name}</span>;
  return (
    <Link
      to={`/members/${slug}`}
      className={`${className} rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {name}
    </Link>
  );
}
