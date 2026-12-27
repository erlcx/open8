import { Card, ErrorState, Forbidden, LoadingState, PageHeader, Stack, useToast } from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import type { Rank } from "../../lib/api";
import { useMembers } from "../../lib/members";
import { useDeleteRank, useRank, useRanks, useReorderRanks } from "../../lib/ranks";
import { useCommunityContext } from "../communities/community-layout";
import { RankActionsMenu } from "./rank-actions-menu";
import { RankFormDialog } from "./rank-form-dialog";
import { RankLadder } from "./rank-ladder";
import { RankMembers } from "./rank-members";

/** Owner pinned to the top, Everyone to the bottom, custom ranks by position between. */
function communityRankOrder(a: Rank, b: Rank): number {
  const weight = (rank: Rank) =>
    rank.systemKey === "owner" ? -Infinity : rank.systemKey === "everyone" ? Infinity : rank.position;
  return weight(a) - weight(b);
}

export function CommunityRanksPage() {
  const { viewer, preview } = useCommunityContext();
  const { toast } = useToast();
  const query = useRanks(undefined, { enabled: viewer.canManageRanks });
  const reorder = useReorderRanks();
  const remove = useDeleteRank();

  if (!viewer.canManageRanks || (query.isError && isForbidden(query.error))) {
    return (
      <Forbidden
        requiredPermission="cms.ranks.manage"
        description="You don't have permission to manage the community's ranks."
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
        title="Community ranks"
        count={query.data && communityRanks.length}
        description="These apply across the whole community. Each department has its own ranks too."
        actions={<RankFormDialog lockedCommunity />}
      />

      {query.isPending ? (
        <LoadingState label="Loading ranks…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <Card>
          <RankLadder
            ranks={communityRanks}
            canManage
            canMove={(rank) => !rank.systemKey}
            onMove={move}
            members={(rank) => <CommunityRankMembers rank={rank} />}
            menu={(rank) => (
              <RankActionsMenu
                rank={rank}
                lockedCommunity
                canViewAs={preview.canUse}
                viewAsLabel={rank.name}
                onDelete={rank.systemKey ? undefined : () => handleDelete(rank)}
              />
            )}
          />
        </Card>
      )}
    </Stack>
  );
}

/** The list of ranks doesn't say who holds them, so each asks for its own. There are a handful. */
function CommunityRankMembers({ rank }: { rank: Rank }) {
  const { viewer } = useCommunityContext();
  const isEveryone = rank.systemKey === "everyone";
  const query = useRank(rank.id, { enabled: !isEveryone });
  // The members list is where the names to pick from come from.
  const canAssign = viewer.canManageMembers && viewer.canReadMembers && !rank.systemKey;
  const members = useMembers({ status: "active" }, { enabled: canAssign });

  if (isEveryone) return "Every member";
  if (query.isPending) return null;
  if (query.isError) return <span className="text-destructive">Couldn't load</span>;

  return (
    <RankMembers
      rank={rank}
      holders={query.data.members}
      candidates={
        canAssign
          ? (members.data ?? []).map((member) => ({ membership: member, account: member.account }))
          : undefined
      }
      canManage={viewer.canManageMembers}
      lossNote="They lose the permissions that come with this rank."
    />
  );
}
