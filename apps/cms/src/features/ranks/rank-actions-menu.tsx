import { useState } from "react";
import { Eye, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton
} from "@openten8/ui";

import type { Rank } from "../../lib/api";
import { useConfirm } from "../../lib/use-confirm";
import { useViewAs } from "../communities/view-as-context";
import { RankFormDialog } from "./rank-form-dialog";

interface RankActionsMenuProps {
  rank: Rank;
  /** Lock the edit dialog to community scope (community ranks screen). */
  lockedCommunity?: boolean;
  /** Lock the edit dialog to a department (department ranks tab). */
  lockedDepartmentId?: string;
  /** Whether the current user may "view as" a rank (the owner or a community admin). */
  canViewAs: boolean;
  /** Banner label shown while previewing this rank. */
  viewAsLabel: string;
  /**
   * Delete handler. Omit for ranks that can't be deleted (built-in ranks).
   * Rejecting keeps the confirm dialog open and shows why.
   */
  onDelete?: () => Promise<void> | void;
}

/**
 * Per-rank actions menu: edit, "view as" (preview the CMS as this rank), and
 * delete. Edit/delete dialogs are controlled so they open cleanly from the menu.
 */
export function RankActionsMenu({
  rank,
  lockedCommunity,
  lockedDepartmentId,
  canViewAs,
  viewAsLabel,
  onDelete
}: RankActionsMenuProps) {
  const viewAs = useViewAs();
  const { confirm, dialog } = useConfirm();
  const [editOpen, setEditOpen] = useState(false);

  // Previewing the Owner rank is just being yourself — offer it for every other rank.
  const showViewAs = canViewAs && rank.systemKey !== "owner";

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton size="sm" variant="ghost" label={`${rank.name} actions`}>
            <MoreHorizontal />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditOpen(true)}>
            <Pencil aria-hidden />
            Edit
          </DropdownMenuItem>
          {showViewAs ? (
            <DropdownMenuItem onSelect={() => viewAs.setView(rank.id, viewAsLabel)}>
              <Eye aria-hidden />
              View as
            </DropdownMenuItem>
          ) : null}
          {onDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                onSelect={() =>
                  confirm({
                    title: `Delete ${rank.name}?`,
                    description:
                      "Members holding this rank lose its permissions and fall back to Everyone.",
                    confirmLabel: `Delete ${rank.name}`,
                    destructive: true,
                    onConfirm: onDelete
                  })
                }
              >
                <Trash2 aria-hidden />
                Delete
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <RankFormDialog
        rank={rank}
        lockedCommunity={lockedCommunity}
        lockedDepartmentId={lockedDepartmentId}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      {dialog}
    </>
  );
}
