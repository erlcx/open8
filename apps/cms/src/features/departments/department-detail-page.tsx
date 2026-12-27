import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import {
  Button,
  Card,
  DepartmentCrest,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Forbidden,
  IconButton,
  LoadingState,
  PageHeader,
  RankInsignia,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast
} from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import { BackLink } from "../../components/back-link";
import { MemberLink } from "../../components/member-link";
import type { DepartmentDetail, DepartmentMember } from "../../lib/api";
import { useDepartment, useRemoveDepartmentMember } from "../../lib/departments";
import { useRanks } from "../../lib/ranks";
import { useConfirm } from "../../lib/use-confirm";
import { usePageTitle } from "../../lib/use-page-title";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { ChangeRankDialog, type RankChange } from "../members/change-rank-dialog";
import { MemberAvatar } from "../members/member-avatar";
import { MemberStatusIndicator } from "../members/member-status-indicator";
import { RankLadder } from "../ranks/rank-ladder";
import { RankMembers } from "../ranks/rank-members";
import { AddToDepartmentDialog } from "./add-to-department-dialog";
import { CallsignCell } from "./callsign-cell";
import { DepartmentSettings } from "./department-settings";

const nameOf = (member: DepartmentMember) => member.membership.displayName ?? member.account.displayName;

export function DepartmentDetailPage() {
  const { departmentId } = useParams<{ departmentId: string }>();
  const query = useDepartment(departmentId as string);
  usePageTitle(query.data?.name);

  if (query.isPending) {
    return <LoadingState label="Loading department…" />;
  }
  if (query.isError) {
    return isForbidden(query.error) ? (
      <Forbidden
        requiredPermission="cms.departments.read"
        description="You don't have permission to see this department."
      />
    ) : (
      <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
    );
  }
  return <DepartmentPage department={query.data} />;
}

function DepartmentPage({ department }: { department: DepartmentDetail }) {
  const { viewer } = useCommunityContext();
  // What they may do in this department, from staff ranks or its own.
  const { canManage, canManageMembers, canManageRanks } = department.viewer;
  // In the URL: a link to a department's ranks is a thing people send.
  const [tab, setTab] = useSearchParamState("tab", "members");
  const [adding, setAdding] = useState(false);

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={viewer.canReadDepartments ? <BackLink to="/departments">Departments</BackLink> : undefined}
        icon={<DepartmentCrest department={department} size="lg" />}
        title={department.name}
        description={department.description ?? undefined}
        actions={
          <>
            {viewer.canReadAudit ? (
              <Button asChild variant="ghost">
                <Link to={`/settings/activity?objectId=${department.id}`}>Activity</Link>
              </Button>
            ) : null}
            {/* The people to choose from come from the members list. */}
            {tab === "members" && canManageMembers && viewer.canReadMembers ? (
              <Button onClick={() => setAdding(true)}>Add members</Button>
            ) : null}
            {tab === "ranks" && canManageRanks ? (
              <Button asChild>
                <Link to={`/departments/${department.slug}/ranks/new`}>Add rank</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="members">
            Members <span className="font-normal text-muted-foreground">{department.members.length}</span>
          </TabsTrigger>
          <TabsTrigger value="ranks">
            Ranks <span className="font-normal text-muted-foreground">{department.ranks.length}</span>
          </TabsTrigger>
          {canManage ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="members">
          <Roster department={department} canManage={canManageMembers} />
        </TabsContent>

        <TabsContent value="ranks">
          <DepartmentRanks department={department} />
        </TabsContent>

        {/* `forceMount`: the settings hold an unsaved draft, and Radix unmounts inactive tabs. */}
        {canManage ? (
          <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
            <DepartmentSettings department={department} />
          </TabsContent>
        ) : null}
      </Tabs>

      <AddToDepartmentDialog department={department} open={adding} onOpenChange={setAdding} />
    </Stack>
  );
}

/** Everyone in the department under the rank they have, highest first. */
function Roster({ department, canManage }: { department: DepartmentDetail; canManage: boolean }) {
  const [rankChange, setRankChange] = useState<RankChange | null>(null);

  const groups = useMemo(() => {
    const members = department.members.slice().sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const ranked = department.ranks
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((rank) => ({ rank, members: members.filter((member) => member.rank?.id === rank.id) }));
    return [...ranked, { rank: null, members: members.filter((member) => !member.rank) }].filter(
      (group) => group.members.length > 0
    );
  }, [department]);

  if (groups.length === 0) {
    return <EmptyState title="Nobody is in this department yet" />;
  }
  return (
    <Card>
      <div className="divide-y divide-border">
        {groups.map(({ rank, members }) => (
          <section key={rank?.id ?? "none"} aria-label={rank?.name ?? "No rank"}>
            <h2 className="flex h-10 items-center gap-2 bg-muted px-5 text-sm font-semibold">
              {rank?.iconUrl ? <RankInsignia src={rank.iconUrl} /> : null}
              {rank?.name ?? "No rank"}
              <span className="font-normal text-muted-foreground">{members.length}</span>
            </h2>
            <ul className="divide-y divide-border text-sm">
              {members.map((member) => (
                <RosterRow
                  key={member.assignment.id}
                  member={member}
                  department={department}
                  canManage={canManage}
                  onChangeRank={setRankChange}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      <ChangeRankDialog change={rankChange} onClose={() => setRankChange(null)} />
    </Card>
  );
}

function RosterRow({
  member,
  department,
  canManage,
  onChangeRank
}: {
  member: DepartmentMember;
  department: DepartmentDetail;
  canManage: boolean;
  onChangeRank: (change: RankChange) => void;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const remove = useRemoveDepartmentMember(department.id);
  const name = nameOf(member);
  const { membership, rank } = member;

  // Errors propagate: the question stays open and reports them.
  async function handleRemove() {
    await remove.mutateAsync(membership.id);
    toast({ title: `Removed ${name} from ${department.name}`, variant: "success" });
  }

  return (
    <li className="flex items-center gap-3 py-2 pl-5 pr-3">
      <MemberAvatar account={member.account} name={name} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-0.5">
        <div className="min-w-40 flex-1 leading-[18px]">
          <MemberLink slug={membership.slug} className="break-words font-semibold">
            {name}
          </MemberLink>
          <span className="block text-[13px] text-muted-foreground">
            {membership.robloxUsername ?? member.account.robloxUsername}
          </span>
        </div>
        <MemberStatusIndicator status={membership.status} />
        <div className="sm:w-32">
          <CallsignCell
            department={department}
            membershipId={membership.id}
            memberName={name}
            current={member.assignment.callsign}
            canManage={canManage}
          />
        </div>
      </div>
      {canManage ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton label={`Actions for ${name}`} size="sm" className="text-muted-foreground">
              <MoreHorizontal />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {membership.status === "active" ? (
              <DropdownMenuItem
                onSelect={() => onChangeRank({ member: { id: membership.id, name }, department, current: rank })}
              >
                Change rank
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              destructive
              onSelect={() =>
                confirm({
                  title: `Remove ${name} from ${department.name}?`,
                  description: "They lose their rank and callsign here. They stay a member of the community.",
                  confirmLabel: "Remove from department",
                  destructive: true,
                  onConfirm: handleRemove
                })
              }
            >
              Remove from department
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {dialog}
    </li>
  );
}

function DepartmentRanks({ department }: { department: DepartmentDetail }) {
  const query = useRanks(department.id);

  if (query.isPending) {
    return <LoadingState label="Loading ranks…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  if (query.data.length === 0) {
    return <EmptyState title="No ranks yet" />;
  }
  return (
    <Card>
      <RankLadder
        ranks={query.data}
        pathOf={(rank) => `/departments/${department.slug}/ranks/${rank.id}`}
        viewAsLabel={(rank) => `${rank.name}, ${department.name}`}
        members={(rank) => (
          <RankMembers
            rank={rank}
            holders={department.members.filter((member) => member.rank?.id === rank.id)}
            candidates={
              rank.canGive ? department.members.filter((member) => member.membership.status === "active") : undefined
            }
            canManage={department.viewer.canManageMembers}
            lossNote="They stay in the department without a rank, and lose the permissions that come with this one."
          />
        )}
      />
    </Card>
  );
}
