import { Link } from "react-router-dom";
import { Button, Card, ErrorState, Forbidden, LoadingState, PageHeader, Stack } from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import { BackLink } from "../../components/back-link";
import type { ListedRank, Rank } from "../../lib/api";
import { useMembers } from "../../lib/members";
import { useRank, useRanks } from "../../lib/ranks";
import { useCommunityContext } from "../communities/community-layout";
import { RankLadder } from "./rank-ladder";
import { RankMembers } from "./rank-members";

/** Owner pinned to the top, Everyone to the bottom, custom ranks by position between. */
function communityRankOrder(a: Rank, b: Rank): number {
  const weight = (rank: Rank) =>
    rank.systemKey === "owner" ? -Infinity : rank.systemKey === "everyone" ? Infinity : rank.position;
  return weight(a) - weight(b);
}

export const communityLadder = (ranks: ListedRank[]) =>
  ranks.filter((rank) => rank.departmentId === null).sort(communityRankOrder);

export function CommunityRanksPage() {
  const { viewer } = useCommunityContext();
  const query = useRanks(undefined, { enabled: viewer.canManageRanks });

  if (!viewer.canManageRanks || (query.isError && isForbidden(query.error))) {
    return (
      <Forbidden
        requiredPermission="cms.ranks.manage"
        description="You don't have permission to manage the staff ranks."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/departments">Departments</BackLink>}
        title="Staff ranks"
        description="These work across the whole community. A department's own ranks only work inside it."
        actions={
          <Button asChild>
            <Link to="/ranks/new">Add rank</Link>
          </Button>
        }
      />

      {query.isPending ? (
        <LoadingState label="Loading ranks…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <Card>
          <RankLadder
            ranks={communityLadder(query.data)}
            pathOf={(rank) => `/ranks/${rank.id}`}
            viewAsLabel={(rank) => rank.name}
            members={(rank) => <StaffRankMembers rank={rank} />}
          />
        </Card>
      )}
    </Stack>
  );
}

/** The list of ranks doesn't say who has them, so each asks for its own. There are a handful. */
function StaffRankMembers({ rank }: { rank: ListedRank }) {
  const { viewer } = useCommunityContext();
  const isEveryone = rank.systemKey === "everyone";
  const query = useRank(rank.id, { enabled: !isEveryone });
  // The members list is where the names to pick from come from.
  const canAssign = rank.canGive && viewer.canReadMembers;
  const members = useMembers({ status: "active" }, { enabled: canAssign });

  if (isEveryone) return <span className="text-muted-foreground">Every member</span>;
  if (query.isPending) return null;
  if (query.isError) return <span className="text-destructive">Couldn't load who has it</span>;

  return (
    <RankMembers
      rank={rank}
      holders={query.data.members}
      candidates={
        canAssign
          ? (members.data ?? []).map((member) => ({ membership: member, account: member.account }))
          : undefined
      }
      canManage={viewer.canManageMembers && !rank.systemKey}
      lossNote="They lose the permissions that come with this rank."
    />
  );
}
