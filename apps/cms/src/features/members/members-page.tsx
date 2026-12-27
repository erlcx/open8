import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Button,
  Badge,
  Card,
  EmptyState,
  DepartmentPlate,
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
import { memberStatuses, type MemberStatus } from "@open8/types";

import { useMembers } from "../../lib/members";
import { errorMessage, isForbidden } from "@open8/api-client";
import type { MemberListItem } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { MemberActionsMenu } from "./member-actions";
import { MemberAvatar } from "./member-avatar";
import { statusLabel } from "./member-status";
import { MemberStatusIndicator } from "./member-status-indicator";

export function MembersPage() {
  const { community, viewer } = useCommunityContext();

  // Filters live in the URL so a filtered roster is linkable and Back works.
  const [statusFilter, setStatusFilter] = useSearchParamState("status", "all");
  const [search, setSearch] = useSearchParamState("q", "", { replace: true });
  const [searchInput, setSearchInput] = useState(search);
  const [debounced, setDebounced] = useState(search);

  // Debounce the search box so each keystroke doesn't fire a request.
  useEffect(() => {
    const id = setTimeout(() => {
      setDebounced(searchInput.trim());
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput, setSearch]);

  const filters = useMemo(
    () => ({
      status: statusFilter === "all" ? undefined : (statusFilter as MemberStatus),
      search: debounced || undefined
    }),
    [statusFilter, debounced]
  );
  const filtered = Boolean(filters.status || filters.search);

  const query = useMembers(filters);
  // With no insignia anywhere, the space kept for them would only be a gap.
  const insignia = (query.data ?? []).some((member) =>
    member.departments.some((posting) => posting.rank?.iconUrl)
  );

  if (query.isError && isForbidden(query.error)) {
    return (
      <Forbidden
        requiredPermission="cms.members.read"
        description="You don't have permission to see the members."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        title="Members"
        count={query.data?.length}
        actions={
          <>
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="RosaLindgren44"
              className="w-full sm:w-60"
              aria-label="Search by name or Roblox username"
              type="search"
            />
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40" aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {memberStatuses.map((status) => (
                  <SelectItem key={status} value={status}>
                    {statusLabel[status]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {viewer.canManageMembers ? (
              <Button asChild size="sm">
                <Link to="/add-members">Add members</Link>
              </Button>
            ) : null}
          </>
        }
      />

      {query.isPending ? (
        <LoadingState label="Loading members…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState title={filtered ? "Nobody matches your search" : "No members yet"} />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Rank</TableHead>
                <TableHead>Callsign</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>
                  <span className="sr-only">Status</span>
                </TableHead>
                {viewer.canManageMembers ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  insignia={insignia}
                  canManage={viewer.canManageMembers}
                  isOwner={member.accountId === community.ownerAccountId}
                />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

interface MemberRowProps {
  member: MemberListItem;
  insignia: boolean;
  canManage: boolean;
  isOwner: boolean;
}

function MemberRow({ member, insignia, canManage, isOwner }: MemberRowProps) {
  const name = member.displayName ?? member.account.displayName;
  const robloxUsername = member.robloxUsername ?? member.account.robloxUsername;
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/members/${member.slug}`}
          className="group flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MemberAvatar account={member.account} name={name} />
          <span className="min-w-0 whitespace-nowrap leading-[18px]">
            <span className="flex items-center gap-2 font-semibold">
              <span className="group-hover:underline">{name}</span>
              {isOwner ? <Badge>Owner</Badge> : null}
            </span>
            {robloxUsername ? (
              <span className="block text-[13px] text-muted-foreground">{robloxUsername}</span>
            ) : null}
          </span>
        </Link>
      </TableCell>
      <TableCell>
        {member.departments.map(({ rank, ...department }) => (
          <span key={department.id} className="flex h-6 items-center gap-3 whitespace-nowrap">
            {insignia ? <RankInsignia src={rank?.iconUrl} /> : null}
            {rank ? rank.name : <span className="text-muted-foreground">No rank</span>}
            <DepartmentPlate department={department} />
          </span>
        ))}
      </TableCell>
      <TableCell>
        {member.departments.map((posting) => (
          <span key={posting.id} className="text-callsign flex h-6 items-center whitespace-nowrap">
            {posting.callsign}
          </span>
        ))}
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(member.joinedAt)}</TableCell>
      <TableCell className="whitespace-nowrap">
        <MemberStatusIndicator status={member.status} />
      </TableCell>
      {canManage ? (
        <TableCell className="text-right">
          {isOwner ? null : (
            <MemberActionsMenu membershipId={member.id} status={member.status} memberName={name} />
          )}
        </TableCell>
      ) : null}
    </TableRow>
  );
}
