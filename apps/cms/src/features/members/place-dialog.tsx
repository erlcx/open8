import { useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast
} from "@open8/ui";

import { useDepartments, usePlaceMembers } from "../../lib/departments";
import { DepartmentField, RankField, usePlacement } from "./placement";

export interface Placeable {
  id: string;
  name: string;
  /** Where they are already. */
  departments: { id: string; rank: { id: string } | null }[];
}

/** Put one or more members in a department, at a rank. Open while there is somebody to place. */
export function PlaceDialog({
  members,
  onClose,
  onPlaced
}: {
  members: Placeable[];
  onClose: () => void;
  onPlaced?: () => void;
}) {
  return (
    <Dialog open={members.length > 0} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <PlaceForm members={members} onClose={onClose} onPlaced={onPlaced} />
      </DialogContent>
    </Dialog>
  );
}

function PlaceForm({ members: opened, onClose, onPlaced }: Parameters<typeof PlaceDialog>[0]) {
  const { toast } = useToast();
  const placement = usePlacement();
  const departments = useDepartments();
  const place = usePlaceMembers();
  // Who it opened for, so the title stays put while it closes. Shrinks to those who failed.
  const [members, setMembers] = useState(opened);

  const { departmentId, rankId } = placement;
  const rank = placement.ranks.find((entry) => entry.id === rankId);
  const department = departments.data?.find((entry) => entry.id === departmentId);
  const postingOf = (member: Placeable) => member.departments.find((posting) => posting.id === departmentId);
  const already = members.filter(postingOf);
  const who = members.length === 1 ? members[0].name : `${members.length} members`;

  const whoIsThere =
    already.length === 1
      ? `${already[0].name} is`
      : already.length === members.length
        ? "They're all"
        : `${already.length} of them are`;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!departmentId || !department) return;
    const problems = await place.mutateAsync({
      departmentId,
      rankId,
      people: members.map((member) => ({
        id: member.id,
        name: member.name,
        assigned: Boolean(postingOf(member)),
        rankId: postingOf(member)?.rank?.id ?? null
      }))
    });
    const placed = members.length - problems.length;
    if (placed > 0) {
      toast({
        title: `Added ${members.length === 1 ? who : placed === 1 ? "1 member" : `${placed} members`} to ${department.name}`,
        variant: "success"
      });
    }
    if (problems.length === 0) {
      onPlaced?.();
      onClose();
    } else {
      setMembers(members.filter((member) => problems.some(({ person }) => person.id === member.id)));
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Add {who} to a department</DialogTitle>
        <DialogDescription className={already.length === 0 ? "sr-only" : undefined}>
          {already.length === 0
            ? "Choose the department and the rank they start with."
            : `${whoIsThere} there already and will ${rank ? `be ${rank.name} from now on` : "stay as they are"}.`}
        </DialogDescription>
      </DialogHeader>

      {place.data?.length ? (
        <Alert variant="destructive">
          <AlertTitle>Some people couldn't be added</AlertTitle>
          <AlertDescription>
            <ul>
              {place.data.map(({ person, message }) => (
                <li key={person.id}>
                  {person.name}: {message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <DepartmentField placement={placement} />
      <RankField placement={placement} />

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={place.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={place.isPending} disabled={!departmentId || !placement.ready}>
          Add to department
        </Button>
      </DialogFooter>
    </form>
  );
}
