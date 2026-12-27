import { Link, useNavigate } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton
} from "@open8/ui";

import type { ListedRank } from "../../lib/api";
import { useConfirm } from "../../lib/use-confirm";
import { useCommunityContext } from "../communities/community-layout";
import { useViewAs } from "../communities/view-as-context";

export const deleteRankConsequence = "Everyone who has it loses it, and the permissions that come with it.";

interface RankActionsMenuProps {
  rank: ListedRank;
  /** The rank's own page. */
  path: string;
  /** What the banner calls it while the site is shown as this rank. */
  viewAsLabel: string;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** Rejecting keeps the question open and shows why. */
  onDelete: () => Promise<void>;
}

/** What can be done with one rank in a ladder. */
export function RankActionsMenu({ rank, path, viewAsLabel, onMoveUp, onMoveDown, onDelete }: RankActionsMenuProps) {
  const { preview } = useCommunityContext();
  const viewAs = useViewAs();
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirm();

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton size="sm" label={`Actions for ${rank.name}`}>
            <MoreHorizontal />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link to={path}>{rank.canManage ? "Edit" : "See permissions"}</Link>
          </DropdownMenuItem>
          {/* Seeing the site as the owner is just being yourself. */}
          {preview.canUse && rank.systemKey !== "owner" ? (
            <DropdownMenuItem
              onSelect={() => {
                viewAs.setView(rank.id, viewAsLabel);
                navigate("/");
              }}
            >
              See the site as {rank.name}
            </DropdownMenuItem>
          ) : null}
          {/* Phones have no room for the arrows beside the menu. */}
          {onMoveUp ? (
            <DropdownMenuItem className="sm:hidden" onSelect={onMoveUp}>
              Move up
            </DropdownMenuItem>
          ) : null}
          {onMoveDown ? (
            <DropdownMenuItem className="sm:hidden" onSelect={onMoveDown}>
              Move down
            </DropdownMenuItem>
          ) : null}
          {rank.canManage && !rank.systemKey ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                onSelect={() =>
                  confirm({
                    title: `Delete ${rank.name}?`,
                    description: deleteRankConsequence,
                    confirmLabel: "Delete rank",
                    destructive: true,
                    onConfirm: onDelete
                  })
                }
              >
                Delete
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog}
    </>
  );
}
