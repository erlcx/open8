import type { ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  IconButton,
  RankInsignia,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@open8/ui";

import type { Rank } from "../../lib/api";

/**
 * What a rank allows, in a few words. An administrator rank allows everything its scope
 * does and stores no permissions of its own, so counting them would call it powerless.
 */
function rankAccess(rank: Rank): string {
  if (rank.isAdmin) return "Everything";
  const count = rank.permissions.length;
  if (count === 0) return "Nothing extra";
  return `${count} ${count === 1 ? "permission" : "permissions"}`;
}

/** Ranks from the top down: insignia, who holds each, and what it allows. */
export function RankLadder({
  ranks,
  canManage,
  canMove,
  onMove,
  members,
  menu
}: {
  /** In order, highest first. */
  ranks: Rank[];
  canManage: boolean;
  canMove: (rank: Rank) => boolean;
  onMove: (rank: Rank, direction: -1 | 1) => void;
  members: (rank: Rank) => ReactNode;
  menu: (rank: Rank) => ReactNode;
}) {
  // With no insignia anywhere, the space kept for them would only be a gap.
  const insignia = ranks.some((rank) => rank.iconUrl);
  const movable = ranks.filter(canMove);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Rank</TableHead>
          <TableHead>Members</TableHead>
          <TableHead>Allows</TableHead>
          {canManage ? (
            <TableHead className="w-px">
              <span className="sr-only">Actions</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {ranks.map((rank) => (
          <TableRow key={rank.id}>
            <TableCell>
              <span className="flex h-8 items-center gap-3 whitespace-nowrap font-semibold">
                {insignia ? <RankInsignia src={rank.iconUrl} className="size-7" /> : null}
                {rank.name}
              </span>
            </TableCell>
            <TableCell className="whitespace-nowrap">{members(rank)}</TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground">{rankAccess(rank)}</TableCell>
            {canManage ? (
              <TableCell>
                <div className="flex items-center justify-end gap-1 text-muted-foreground">
                  {canMove(rank) ? (
                    <>
                      <IconButton
                        label={`Move ${rank.name} up`}
                        size="sm"
                        disabled={rank === movable[0]}
                        onClick={() => onMove(rank, -1)}
                      >
                        <ChevronUp />
                      </IconButton>
                      <IconButton
                        label={`Move ${rank.name} down`}
                        size="sm"
                        disabled={rank === movable[movable.length - 1]}
                        onClick={() => onMove(rank, 1)}
                      >
                        <ChevronDown />
                      </IconButton>
                    </>
                  ) : null}
                  {menu(rank)}
                </div>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
