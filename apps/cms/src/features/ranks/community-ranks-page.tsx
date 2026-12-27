import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ShieldCheck, UserMinus, Users } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Combobox,
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  EmptyState,
  EntityIcon,
  ErrorState,
  Forbidden,
  IconButton,
  LoadingState,
  PageHeader,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast
} from "@open8/ui";

import type { Rank, RankMemberAssignment } from "../../lib/api";
import {
  useDeleteRank,
  useDemoteRankMember,
  usePromoteRankMember,
  useRank,
  useRanks,
  useReorderRanks
} from "../../lib/ranks";
import { useMembers } from "../../lib/members";
import { errorMessage, isForbidden } from "@open8/api-client";
import { MemberLink } from "../../components/member-link";
import { useConfirm } from "../../lib/use-confirm";
import { useCommunityContext } from "../communities/community-layout";
import { RankActionsMenu } from "./rank-actions-menu";
import { RankFormDialog } from "./rank-form-dialog";

/** Owner pinned to the top, Everyone to the bottom, custom ranks by position between. */
function communityRankOrder(a: Rank, b: Rank): number {
  const weight = (rank: Rank) =>
    rank.systemKey === "owner" ? -Infinity : rank.systemKey === "everyone" ? Infinity : rank.position;
  return weight(a) - weight(b);
}

export function CommunityRanksPage() {
  const { community, viewer, preview } = useCommunityContext();
  const { toast } = useToast();
  const query = useRanks(undefined, { enabled: viewer.canManageRanks });
  const reorder = useReorderRanks();
  const remove = useDeleteRank();

  if (!viewer.canManageRanks) {
    return (
      <Forbidden
        requiredPermission="cms.ranks.manage"
        description="You don't have permission to manage this community's ranks."
      />
    );
  }

  const communityRanks = (query.data ?? [])
    .filter((rank) => rank.departmentId === null)
    .sort(communityRankOrder);
  // Only custom ranks reorder; Owner/Everyone stay pinned.
  const customRanks = communityRanks.filter((rank) => !rank.systemKey);

  function move(rank: Rank, direction: -1 | 1) {
    const index = customRanks.findIndex((entry) => entry.id === rank.id);
    const target = index + direction;
    if (target < 0 || target >= customRanks.length) return;
    const next = [...customRanks];
    [next[index], next[target]] = [next[target], next[index]];
    reorder.mutate(
      next.map((entry, position) => ({ rankId: entry.id, position: position + 1 })),
      { onError: (error) => toast({ title: errorMessage(error), variant: "destructive" }) }
    );
  }

  // Errors propagate: the actions menu's confirm dialog keeps itself open and reports them.
  async function handleDelete(rank: Rank) {
    await remove.mutateAsync(rank.id);
    toast({ title: `Deleted ${rank.name}`, variant: "success" });
  }

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Community ranks"
        description="Your community-wide staff ladder. Each rank carries the permissions you give it; Owner and Everyone are built in."
        actions={<RankFormDialog lockedCommunity />}
      />

      {query.isPending ? (
        <LoadingState label="Loading ranks…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden requiredPermission="cms.ranks.manage" />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : communityRanks.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck aria-hidden />}
          title="No community ranks yet"
          description="Create ranks like Admin or Moderator and give each the permissions it needs."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Authority</TableHead>
                <TableHead>Members</TableHead>
                <TableHead className="w-px text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {communityRanks.map((rank) => {
                const customIndex = customRanks.findIndex((entry) => entry.id === rank.id);
                return (
                  <TableRow key={rank.id}>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        <EntityIcon src={rank.iconUrl} alt="" className="size-7" />
                        <span className="font-medium text-foreground">{rank.name}</span>
                        {rank.systemKey ? <Badge variant="info">Built-in</Badge> : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      <RankAuthority rank={rank} />
                    </TableCell>
                    <TableCell>
                      <RankMembersDrawer rank={rank} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        {rank.systemKey ? null : (
                          <>
                            <IconButton
                              size="sm"
                              variant="ghost"
                              label={`Move ${rank.name} up`}
                              disabled={customIndex <= 0}
                              onClick={() => move(rank, -1)}
                            >
                              <ChevronUp />
                            </IconButton>
                            <IconButton
                              size="sm"
                              variant="ghost"
                              label={`Move ${rank.name} down`}
                              disabled={customIndex === customRanks.length - 1}
                              onClick={() => move(rank, 1)}
                            >
                              <ChevronDown />
                            </IconButton>
                          </>
                        )}
                        <RankActionsMenu
                          rank={rank}
                          lockedCommunity
                          canViewAs={preview.canUse}
                          viewAsLabel={rank.name}
                          onDelete={rank.systemKey ? undefined : () => handleDelete(rank)}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

/**
 * What a rank can actually do — the same cell the department ladder uses.
 *
 * An Administrator rank carries every permission its scope allows and stores
 * none explicitly, so reading the list alone would report the community's most
 * powerful rank as "None".
 */
function RankAuthority({ rank }: { rank: Rank }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {rank.isAdmin ? (
        <Badge variant="success">Administrator</Badge>
      ) : rank.permissions.length > 0 ? (
        <Badge variant="primary">
          {rank.permissions.length} {rank.permissions.length === 1 ? "permission" : "permissions"}
        </Badge>
      ) : (
        <span className="text-xs text-muted-foreground">None</span>
      )}
      {rank.isAdmin || rank.permissions.some((key) => key.startsWith("cad.")) ? (
        <Badge variant="info">CAD</Badge>
      ) : null}
    </span>
  );
}

/**
 * Who holds a community rank, with the roster behind a drawer.
 *
 * The ranks list carries no headcount, so this reads it off the rank detail —
 * one small request per rank. A community ladder is a handful of rows (Owner,
 * Everyone, and a few staff ranks), and knowing a rank has nobody in it is
 * exactly what this screen is for.
 */
function RankMembersDrawer({ rank }: { rank: Rank }) {
  const [open, setOpen] = useState(false);
  const query = useRank(rank.id);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Users aria-hidden />
        Members
        <span className="ml-0.5 tabular-nums text-muted-foreground">
          {query.isPending ? "…" : (query.data?.members.length ?? "—")}
        </span>
      </Button>
      <DrawerContent className="overflow-y-auto">
        <DrawerHeader>
          <DrawerTitle>{rank.name}</DrawerTitle>
          <DrawerDescription>Members holding this community rank.</DrawerDescription>
        </DrawerHeader>
        {open ? <RankRoster rank={rank} /> : null}
      </DrawerContent>
    </Drawer>
  );
}

function RankRoster({ rank }: { rank: Rank }) {
  const { viewer } = useCommunityContext();
  const query = useRank(rank.id);
  const assignedIds = useMemo(
    () => new Set((query.data?.members ?? []).map((member) => member.membership.id)),
    [query.data]
  );

  // The members list is where the names to pick from come from.
  const canAssign = viewer.canManageMembers && viewer.canReadMembers;

  if (query.isPending) {
    return <LoadingState label="Loading members…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  return (
    <Stack gap="md">
      {query.data.members.length === 0 ? (
        <EmptyState
          icon={<Users aria-hidden />}
          title="Nobody holds this rank"
          description={
            rank.systemKey === "everyone"
              ? "Everyone is the baseline every member carries — it has no explicit roster."
              : canAssign
                ? "Assign an active member below to put them at this rank."
                : "Members given this rank will show up here."
          }
        />
      ) : (
        <Stack gap="sm">
          {query.data.members.map((member) => (
            <RankMemberRow
              key={member.assignment.id}
              member={member}
              rankId={rank.id}
              canManage={viewer.canManageMembers}
            />
          ))}
        </Stack>
      )}

      {rank.systemKey || !canAssign ? null : (
        <PromoteControl
          rankId={rank.id}
          assignedMembershipIds={assignedIds}
        />
      )}
    </Stack>
  );
}

function RankMemberRow({
  member,
  rankId,
  canManage
}: {
  member: RankMemberAssignment;
  rankId: string;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const mutation = useDemoteRankMember(rankId);
  const name = member.membership.displayName ?? member.account.displayName ?? "Unknown member";

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDemote() {
    await mutation.mutateAsync(member.membership.id);
    toast({ title: `Removed ${name} from rank`, variant: "success" });
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      <span className="min-w-0">
        <MemberLink slug={member.membership.slug} className="text-sm font-medium text-foreground">
          {name}
        </MemberLink>
        {member.account.robloxUsername ? (
          <span className="ml-2 text-xs text-muted-foreground">@{member.account.robloxUsername}</span>
        ) : null}
      </span>
      {canManage ? (
        <IconButton
          label={`Remove ${name} from rank`}
          size="sm"
          loading={mutation.isPending}
          onClick={() =>
            confirm({
              title: `Remove ${name} from this rank?`,
              description: `${name} falls back to Everyone and loses the permissions this rank carries.`,
              confirmLabel: "Remove from rank",
              destructive: true,
              onConfirm: handleDemote
            })
          }
        >
          <UserMinus />
        </IconButton>
      ) : null}
      {dialog}
    </div>
  );
}

function PromoteControl({
  rankId,
  assignedMembershipIds
}: {
  rankId: string;
  assignedMembershipIds: Set<string>;
}) {
  const { toast } = useToast();
  const membersQuery = useMembers({ status: "active" });
  const promote = usePromoteRankMember(rankId);
  const [selected, setSelected] = useState("");

  const options = useMemo(
    () =>
      (membersQuery.data ?? []).reduce<{ value: string; label: string; iconUrl: string | null }[]>(
        (items, member) => {
          if (assignedMembershipIds.has(member.id)) return items;
          const name = member.displayName ?? member.account.displayName;
          const username = member.robloxUsername ?? member.account.robloxUsername;
          items.push({
            value: member.id,
            label: username ? `${name} (@${username})` : name,
            iconUrl: member.account.imageUrl
          });
          return items;
        },
        []
      ),
    [membersQuery.data, assignedMembershipIds]
  );

  function handlePromote() {
    if (!selected) return;
    promote.mutate(selected, {
      onSuccess: () => {
        toast({ title: "Member assigned to rank", variant: "success" });
        setSelected("");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Combobox
        className="w-full sm:w-64"
        options={options}
        value={selected}
        onChange={setSelected}
        placeholder={membersQuery.isPending ? "Loading members…" : "Assign an active member"}
        searchPlaceholder="Search members"
        emptyText="No eligible members"
        disabled={membersQuery.isPending}
        aria-label="Select a member to assign to this rank"
      />
      <Button onClick={handlePromote} loading={promote.isPending} disabled={!selected}>
        Assign
      </Button>
    </div>
  );
}
