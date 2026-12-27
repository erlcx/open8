import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp } from "lucide-react";
import { IconButton, RankInsignia, useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { ListedRank } from "../../lib/api";
import { formatMinutes } from "../../lib/format";
import { useDeleteRank, useReorderRanks } from "../../lib/ranks";
import { RankActionsMenu } from "./rank-actions-menu";
import { rankSummary } from "./rank-permissions";

/** Ranks from the top down: who holds each, and what it adds to the one below. */
export function RankLadder({
  ranks,
  pathOf,
  viewAsLabel,
  members
}: {
  /** In order, highest first. */
  ranks: ListedRank[];
  pathOf: (rank: ListedRank) => string;
  viewAsLabel: (rank: ListedRank) => string;
  members: (rank: ListedRank) => ReactNode;
}) {
  const { toast } = useToast();
  const reorder = useReorderRanks();
  const remove = useDeleteRank();
  // With no insignia anywhere, the space kept for them would only be a gap.
  const insignia = ranks.some((rank) => rank.iconUrl);
  const custom = ranks.filter((rank) => !rank.systemKey);
  const movable = custom.filter((rank) => rank.canManage);
  const manages = ranks.some((rank) => rank.canManage);

  function move(rank: ListedRank, direction: -1 | 1) {
    const order = [...custom];
    const index = order.indexOf(rank);
    [order[index], order[index + direction]] = [order[index + direction], order[index]];
    reorder.mutate(
      // From 1: the Owner rank is 0.
      order.map((entry, position) => ({ rankId: entry.id, position: position + 1 })),
      { onError: (error) => toast({ title: errorMessage(error), variant: "destructive" }) }
    );
  }

  return (
    <ol className="divide-y divide-border text-sm">
      {ranks.map((rank, index) => {
        const up = movable.includes(rank) && rank !== movable[0] ? () => move(rank, -1) : undefined;
        const down = movable.includes(rank) && rank !== movable.at(-1) ? () => move(rank, 1) : undefined;
        return (
          <li key={rank.id} className="flex items-start gap-3 py-3 pl-5 pr-3 sm:items-center">
            {insignia ? <RankInsignia src={rank.iconUrl} className="size-8" /> : null}
            <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-6">
              <div className="min-w-0 flex-1">
                {manages ? (
                  <Link
                    to={pathOf(rank)}
                    className="rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {rank.name}
                  </Link>
                ) : (
                  <span className="font-semibold">{rank.name}</span>
                )}
                <p className="text-muted-foreground">{rankSummary(rank, ranks[index + 1])}</p>
                {rank.weeklyMinutes ? (
                  <p className="text-muted-foreground">{formatMinutes(rank.weeklyMinutes)} on duty a week</p>
                ) : null}
              </div>
              <div className="sm:w-44">{members(rank)}</div>
            </div>
            {manages ? (
              <div className="flex shrink-0 items-center justify-end gap-1 text-muted-foreground sm:w-28">
                {movable.length > 1 && movable.includes(rank) ? (
                  <span className="hidden gap-1 sm:flex">
                    <IconButton label={`Move ${rank.name} up`} size="sm" disabled={!up} onClick={up}>
                      <ChevronUp />
                    </IconButton>
                    <IconButton label={`Move ${rank.name} down`} size="sm" disabled={!down} onClick={down}>
                      <ChevronDown />
                    </IconButton>
                  </span>
                ) : null}
                <RankActionsMenu
                  rank={rank}
                  path={pathOf(rank)}
                  viewAsLabel={viewAsLabel(rank)}
                  onMoveUp={up}
                  onMoveDown={down}
                  // Errors propagate: the question stays open and reports them.
                  onDelete={async () => {
                    await remove.mutateAsync(rank.id);
                    toast({ title: `Deleted ${rank.name}`, variant: "success" });
                  }}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
