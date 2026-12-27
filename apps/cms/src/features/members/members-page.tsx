import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, Users } from "lucide-react";
import {
  Badge,
  Card,
  EmptyState,
  EntityIcon,
  ErrorState,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  SegmentedControl,
  SegmentedControlItem,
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
import { InviteMemberDialog } from "./invite-member-dialog";
import { MemberActionsMenu } from "./member-actions";
import { MemberAvatar } from "./member-avatar";
import { statusBadgeVariant, statusLabel } from "./member-status";

type StatusFilter = "all" | MemberStatus;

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

  const query = useMembers(filters);

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Members"
        description="Invite, review, and manage your community roster."
        actions={viewer.canManageMembers ? <InviteMemberDialog /> : null}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={statusFilter}
          onValueChange={(value) => value && setStatusFilter(value as StatusFilter)}
          aria-label="Filter by status"
        >
          <SegmentedControlItem value="all">All</SegmentedControlItem>
          {memberStatuses.map((status) => (
            <SegmentedControlItem key={status} value={status}>
              {statusLabel[status]}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by name or Roblox username"
            className="pl-9"
            aria-label="Search members"
          />
        </div>
      </div>

      {query.isPending ? (
        <LoadingState label="Loading members…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden
            requiredPermission="cms.members.read"
            description="You don't have permission to view this community's members."
          />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<Users aria-hidden />}
          title={search || statusFilter !== "all" ? "No members match your filters" : "No members yet"}
          description={
            search || statusFilter !== "all"
              ? "Try a different status or search term."
              : "Invite an existing account to start building your roster."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Departments</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Joined</TableHead>
                {viewer.canManageMembers ? <TableHead className="w-px text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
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
  canManage: boolean;
  isOwner: boolean;
}

function MemberRow({ member, canManage, isOwner }: MemberRowProps) {
  const name = member.displayName ?? member.account.displayName;
  const robloxUsername = member.robloxUsername ?? member.account.robloxUsername;
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/members/${member.slug}`}
          className="flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MemberAvatar account={member.account} name={name} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-medium text-foreground hover:underline">{name}</span>
              {isOwner ? <Badge variant="primary">Owner</Badge> : null}
            </div>
            {robloxUsername ? (
              <div className="truncate text-xs text-muted-foreground">@{robloxUsername}</div>
            ) : null}
          </div>
        </Link>
      </TableCell>
      <TableCell>
        {member.departments.length === 0 ? (
          <span className="text-sm text-muted-foreground">—</span>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {member.departments.map((d) => (
              <Badge key={d.id} variant="outline" className="gap-1.5">
                <EntityIcon src={d.iconUrl} alt="" className="size-4" />
                {d.shortName ?? d.name}
              </Badge>
            ))}
          </div>
        )}
      </TableCell>
      <TableCell>
        <Badge variant={statusBadgeVariant[member.status]}>{statusLabel[member.status]}</Badge>
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">{formatDate(member.joinedAt)}</TableCell>
      {canManage ? (
        <TableCell className="text-right">
          {isOwner ? null : (
            <MemberActionsMenu
              membershipId={member.id}
              status={member.status}
              memberName={name}
            />
          )}
        </TableCell>
      ) : null}
    </TableRow>
  );
}
