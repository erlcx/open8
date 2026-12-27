import { useRef } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@open8/ui";

import { useRanks } from "../../lib/ranks";
import { useChangeRank } from "../ranks/use-change-rank";
import { RankField, usePlacement } from "./placement";

export interface RankChange {
  member: { id: string; name: string };
  department: { id: string; name: string };
  current: { id: string; name: string } | null;
}

/** Change one person's rank in one department. Open while there is a `change`. */
export function ChangeRankDialog({ change, onClose }: { change: RankChange | null; onClose: () => void }) {
  // Stays while the dialog fades out, or it would shrink to an empty box first.
  const last = useRef(change);
  if (change) last.current = change;

  return (
    <Dialog open={change !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        {last.current ? <ChangeRankForm change={last.current} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ChangeRankForm({ change: { member, department, current }, onClose }: { change: RankChange; onClose: () => void }) {
  const placement = usePlacement({ departmentId: department.id, rankId: current?.id });
  const ranks = useRanks(department.id);
  const { change, isPending } = useChangeRank(ranks.data ?? []);
  const next = placement.ranks.find((rank) => rank.id === placement.rankId) ?? null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (await change(member, current, next)) onClose();
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Change {member.name}'s rank</DialogTitle>
        <DialogDescription>In {department.name}.</DialogDescription>
      </DialogHeader>
      <RankField placement={placement} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          loading={isPending}
          disabled={!placement.ready || (next?.id ?? null) === (current?.id ?? null)}
        >
          Change rank
        </Button>
      </DialogFooter>
    </form>
  );
}
