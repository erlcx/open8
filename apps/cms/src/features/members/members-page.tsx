import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  Button,
  Card,
  Checkbox,
  DepartmentPlate,
  DropdownMenuItem,
  EmptyState,
  ErrorState,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  RankInsignia,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import type { MemberListItem, MemberPosting } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useMembers } from "../../lib/members";
import { useSearchParamState } from "@open8/app-shell";
import { useCommunityContext } from "../communities/community-layout";
import { ChangeRankDialog, type RankChange } from "./change-rank-dialog";
import { InvitedView } from "./invited-view";
import { MemberActionsMenu } from "./member-actions";
import { MemberAvatar } from "./member-avatar";
import { isFormer } from "./member-status";
import { MemberStatusIndicator } from "./member-status-indicator";
import { MembersNav } from "./members-nav";
import { PlaceDialog, type Placeable } from "./place-dialog";

const nameOf = (member: MemberListItem) => member.displayName ?? member.account.displayName;
const usernameOf = (member: MemberListItem) => member.robloxUsername ?? member.account.robloxUsername;

const placeable = (member: MemberListItem): Placeable => ({
  id: member.id,
  name: nameOf(member),
  departments: member.departments
});

const ALL = "all";
type SortKey = "name" | "rank" | "joined";

export function MembersPage() {
  const { viewer } = useCommunityContext();
  const [view] = useSearchParamState("view", "current");
  const invited = view === "invited" && viewer.canManageMembers;

  if (!viewer.canReadMembers && !invited) {
    return (
      <Forbidden
        requiredPermission="cms.members.read"
        description="You don't have permission to see the members."
      />
    );
  }
  if (invited) {
    return (
      <Stack gap="lg">
        <PageHeader title="Members" actions={<AddMembersButton />} />
        <MembersNav view="invited" />
        <InvitedView />
      </Stack>
    );
  }
  return view === "former" ? <MemberList key="former" former /> : <MemberList key="current" former={false} />;
}

function AddMembersButton() {
  return (
    <Button asChild>
      <Link to="/add-members">Add members</Link>
    </Button>
  );
}

function MemberList({ former }: { former: boolean }) {
  const { community, viewer } = useCommunityContext();
  const query = useMembers({});
  // In the URL, so a filtered list can be sent to someone and Back works.
  const [search, setSearch] = useSearchParamState("q", "", { replace: true });
  const [department, setDepartment] = useSearchParamState("department", ALL, { replace: true });
  const [sort, setSort] = useSearchParamState("sort", "name", { replace: true });
  const [selected, setSelected] = useState<string[]>([]);
  const [placing, setPlacing] = useState<Placeable[]>([]);
  const [rankChange, setRankChange] = useState<RankChange | null>(null);

  const everyone = useMemo(
    () => (query.data ?? []).filter((member) => isFormer(member.status) === former),
    [query.data, former]
  );
  // Only departments somebody here is in, which also spares a list the viewer may not read.
  const departments = useMemo(() => {
    const found = new Map(everyone.flatMap((member) => member.departments).map((entry) => [entry.id, entry]));
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [everyone]);
  const filteredTo = departments.find((entry) => (entry.shortName ?? entry.id) === department)?.id;

  const members = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return everyone
      .filter((member) => !filteredTo || member.departments.some(({ id }) => id === filteredTo))
      .filter(
        (member) =>
          !needle ||
          [nameOf(member), usernameOf(member), ...member.departments.map(({ callsign }) => callsign)].some((value) =>
            value?.toLowerCase().includes(needle)
          )
      )
      .sort(compare(sort, filteredTo));
  }, [everyone, search, filteredTo, sort]);

  const canManage = viewer.canManageMembers;
  // The departments to choose from come from a list of their own.
  const canPlace = canManage && viewer.canReadDepartments;
  const selectable = members.filter((member) => canPlace && member.status === "active");
  const chosen = selectable.filter((member) => selected.includes(member.id));
  // With no insignia anywhere, the space kept for them would only be a gap.
  const insignia = members.some((member) => member.departments.some(({ rank }) => rank?.iconUrl));
  const narrowed = Boolean(search.trim() || filteredTo);

  const heading = { sort, onSort: setSort };

  return (
    <Stack gap="lg">
      <PageHeader
        title="Members"
        count={query.data && members.length}
        actions={
          <>
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="RosaLindgren44"
              className="w-full sm:w-60"
              aria-label="Search by name, Roblox username or callsign"
              type="search"
            />
            {departments.length > 1 ? (
              <Select value={filteredTo ? department : ALL} onValueChange={setDepartment}>
                <SelectTrigger className="w-44" aria-label="Department">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-w-none">
                  <SelectItem value={ALL}>All departments</SelectItem>
                  {departments.map((entry) => (
                    <SelectItem key={entry.id} value={entry.shortName ?? entry.id}>
                      {entry.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {canManage ? <AddMembersButton /> : null}
          </>
        }
      />
      <MembersNav view={former ? "former" : "current"} />

      {query.isPending ? (
        <LoadingState label="Loading members…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden description="You don't have permission to see the members." />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : members.length === 0 ? (
        <EmptyState
          title={
            narrowed ? "Nobody matches your search" : former ? "Nobody has left or been banned" : "No members yet"
          }
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                {selectable.length > 0 ? (
                  <TableHead className="hidden w-px pr-0 sm:table-cell">
                    <Checkbox
                      className="block"
                      aria-label="Select everyone listed"
                      checked={
                        chosen.length === 0 ? false : chosen.length === selectable.length ? true : "indeterminate"
                      }
                      onCheckedChange={(checked) =>
                        setSelected(checked === true ? selectable.map((member) => member.id) : [])
                      }
                    />
                  </TableHead>
                ) : null}
                <SortHead by="name" {...heading}>
                  Name
                </SortHead>
                <SortHead by="rank" {...heading} className="hidden sm:table-cell">
                  Rank
                </SortHead>
                {former ? null : <TableHead className="hidden sm:table-cell">Callsign</TableHead>}
                <SortHead by="joined" {...heading} className="hidden md:table-cell">
                  {former ? "Left" : "Joined"}
                </SortHead>
                <TableHead className="hidden sm:table-cell">
                  <span className="sr-only">Status</span>
                </TableHead>
                {canManage ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => {
                const isOwner = member.accountId === community.ownerAccountId;
                const name = nameOf(member);
                return (
                  <TableRow key={member.id} data-state={chosen.includes(member) ? "selected" : undefined}>
                    {selectable.length > 0 ? (
                      <TableCell className="hidden w-px pr-0 sm:table-cell">
                        {selectable.includes(member) ? (
                          <Checkbox
                            className="block"
                            aria-label={`Select ${name}`}
                            checked={chosen.includes(member)}
                            onCheckedChange={(checked) =>
                              setSelected((current) =>
                                checked === true
                                  ? [...current, member.id]
                                  : current.filter((entry) => entry !== member.id)
                              )
                            }
                          />
                        ) : null}
                      </TableCell>
                    ) : null}
                    <MemberCells member={member} insignia={insignia} former={former} />
                    {canManage ? (
                      <TableCell className="text-right align-top sm:align-middle">
                        {isOwner && !canPlace ? null : (
                          <MemberActionsMenu
                            membershipId={member.id}
                            status={member.status}
                            memberName={name}
                            fixedStatus={isOwner}
                          >
                            {canPlace && member.status === "active" ? (
                              <>
                                {member.departments.map(({ rank, ...entry }) => (
                                  <DropdownMenuItem
                                    key={entry.id}
                                    onSelect={() =>
                                      setRankChange({
                                        member: { id: member.id, name },
                                        department: entry,
                                        current: rank
                                      })
                                    }
                                  >
                                    Change rank in {entry.shortName ?? entry.name}
                                  </DropdownMenuItem>
                                ))}
                                <DropdownMenuItem onSelect={() => setPlacing([placeable(member)])}>
                                  Add to a department
                                </DropdownMenuItem>
                              </>
                            ) : null}
                          </MemberActionsMenu>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {chosen.length > 0 ? (
        <div
          role="region"
          aria-label="Selected members"
          className="sticky bottom-4 z-20 hidden items-center gap-3 rounded-lg border border-border bg-popover py-3 pl-5 pr-3 shadow-lg sm:flex"
        >
          <p className="flex-1 text-sm">{chosen.length} selected</p>
          <Button variant="ghost" onClick={() => setSelected([])}>
            Clear
          </Button>
          <Button onClick={() => setPlacing(chosen.map(placeable))}>Add to a department</Button>
        </div>
      ) : null}

      <PlaceDialog members={placing} onClose={() => setPlacing([])} onPlaced={() => setSelected([])} />
      <ChangeRankDialog change={rankChange} onClose={() => setRankChange(null)} />
    </Stack>
  );
}

function MemberCells({ member, insignia, former }: { member: MemberListItem; insignia: boolean; former: boolean }) {
  const { community } = useCommunityContext();
  const username = usernameOf(member);
  const facts = [username, member.accountId === community.ownerAccountId && "Owner"].filter(Boolean).join(" · ");

  return (
    <>
      <TableCell className="align-top sm:align-middle">
        <Link
          to={`/members/${member.slug}`}
          className="group flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MemberAvatar account={member.account} name={nameOf(member)} />
          <span className="min-w-0 leading-[18px]">
            <span className="block break-words font-semibold group-hover:underline">{nameOf(member)}</span>
            {facts ? <span className="block text-[13px] text-muted-foreground">{facts}</span> : null}
          </span>
        </Link>
        {/* On a phone everything else is under the name. */}
        <div className="mt-1 space-y-1 pl-11 empty:hidden sm:hidden">
          {member.departments.map((posting) => (
            <p key={posting.id} className="flex flex-wrap items-center gap-x-2">
              <PostingRank posting={posting} />
              <span className="text-callsign text-muted-foreground">{posting.callsign}</span>
            </p>
          ))}
          <MemberStatusIndicator status={member.status} onLeaveUntil={member.onLeaveUntil} />
        </div>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        {member.departments.map((posting) => (
          <span key={posting.id} className="flex h-6 items-center gap-3 whitespace-nowrap">
            {insignia ? <RankInsignia src={posting.rank?.iconUrl} /> : null}
            <PostingRank posting={posting} />
          </span>
        ))}
      </TableCell>
      {former ? null : (
        <TableCell className="hidden sm:table-cell">
          {member.departments.map((posting) => (
            <span key={posting.id} className="text-callsign flex h-6 items-center whitespace-nowrap">
              {posting.callsign}
            </span>
          ))}
        </TableCell>
      )}
      <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
        {formatDate(former ? member.removedAt : member.joinedAt)}
      </TableCell>
      <TableCell className="hidden whitespace-nowrap sm:table-cell">
        <MemberStatusIndicator status={member.status} onLeaveUntil={member.onLeaveUntil} />
      </TableCell>
    </>
  );
}

function PostingRank({ posting: { rank, ...department } }: { posting: MemberPosting }) {
  return (
    <>
      {rank ? rank.name : <span className="text-muted-foreground">No rank</span>}
      <DepartmentPlate department={department} />
    </>
  );
}

/** A column heading that sorts. Pressing the one in use turns it around. */
function SortHead({
  by,
  sort,
  onSort,
  className,
  children
}: {
  by: SortKey;
  sort: string;
  onSort: (sort: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const direction = sort === by ? "ascending" : sort === `-${by}` ? "descending" : undefined;
  return (
    <TableHead aria-sort={direction ?? "none"} className={className}>
      <button
        type="button"
        onClick={() => onSort(direction === "ascending" ? `-${by}` : by)}
        className="-mx-1 inline-flex items-center gap-1 rounded-sm px-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
      >
        {children}
        {direction === "ascending" ? <ArrowUp aria-hidden /> : direction === "descending" ? <ArrowDown aria-hidden /> : null}
      </button>
    </TableHead>
  );
}

/** Rank sorts within a department, highest first. People without one, or without a rank, are last. */
function compare(sort: string, departmentId: string | undefined) {
  const backwards = sort.startsWith("-");
  const key = sort.replace("-", "");
  const byName = (a: MemberListItem, b: MemberListItem) => nameOf(a).localeCompare(nameOf(b));
  const posting = (member: MemberListItem) =>
    departmentId ? member.departments.find(({ id }) => id === departmentId) : member.departments[0];

  const order = (a: MemberListItem, b: MemberListItem) => {
    if (key === "joined") {
      const when = (member: MemberListItem) => member.removedAt ?? member.joinedAt ?? "";
      return when(a).localeCompare(when(b)) || byName(a, b);
    }
    if (key === "rank") {
      const [left, right] = [posting(a), posting(b)];
      if (!left || !right) return Number(!left) - Number(!right) || byName(a, b);
      return (
        left.name.localeCompare(right.name) ||
        (left.rank?.position ?? Infinity) - (right.rank?.position ?? Infinity) ||
        byName(a, b)
      );
    }
    return byName(a, b);
  };
  return backwards ? (a: MemberListItem, b: MemberListItem) => order(b, a) : order;
}
