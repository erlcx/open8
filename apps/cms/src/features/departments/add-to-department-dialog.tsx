import { useId, useState } from "react";
import { Link } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { DepartmentDetail } from "../../lib/api";
import { usePlaceMembers } from "../../lib/departments";
import { useMembers } from "../../lib/members";
import { useCommunityContext } from "../communities/community-layout";
import { MemberAvatar } from "../members/member-avatar";
import { RankField, usePlacement } from "../members/placement";

/** Put people who are already members in a department. */
export function AddToDepartmentDialog({
  department,
  open,
  onOpenChange
}: {
  department: DepartmentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <AddForm department={department} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AddForm({ department, onClose }: { department: DepartmentDetail; onClose: () => void }) {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const members = useMembers({ status: "active" });
  const placement = usePlacement({ departmentId: department.id });
  const place = usePlaceMembers();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);

  const assigned = new Set(department.members.map((member) => member.membership.id));
  const people = (members.data ?? [])
    .filter((member) => !assigned.has(member.id))
    .map((member) => ({
      id: member.id,
      name: member.displayName ?? member.account.displayName,
      username: member.robloxUsername ?? member.account.robloxUsername ?? "",
      account: member.account
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const needle = search.trim().toLowerCase();
  const listed = people.filter(({ name, username }) => `${name} ${username}`.toLowerCase().includes(needle));
  const picked = people.filter((person) => chosen.includes(person.id));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problems = await place.mutateAsync({
      departmentId: department.id,
      rankId: placement.rankId,
      people: picked.map(({ id, name }) => ({ id, name, assigned: false, rankId: null }))
    });
    const added = picked.length - problems.length;
    if (added > 0) {
      toast({
        title: `Added ${picked.length === 1 ? picked[0].name : added === 1 ? "1 member" : `${added} members`} to ${department.name}`,
        variant: "success"
      });
    }
    if (problems.length === 0) onClose();
    else setChosen(problems.map(({ person }) => person.id));
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Add members to {department.name}</DialogTitle>
        {viewer.canManageMembers ? (
          <DialogDescription>
            For someone who isn't a member yet,{" "}
            <Link
              to={`/add-members?department=${department.slug}`}
              className="text-foreground underline underline-offset-2"
            >
              add them by Roblox username
            </Link>
            .
          </DialogDescription>
        ) : (
          <DialogDescription className="sr-only">Choose who to add and the rank they start with.</DialogDescription>
        )}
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

      <div className="grid gap-2">
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="RosaLindgren44"
          aria-label="Search by name or Roblox username"
        />
        <ul className="h-60 overflow-y-auto rounded border border-border p-1 text-sm" aria-label="Members">
          {listed.map((person) => (
            <PersonOption
              key={person.id}
              person={person}
              checked={chosen.includes(person.id)}
              onChange={(checked) =>
                setChosen((current) =>
                  checked ? [...current, person.id] : current.filter((entry) => entry !== person.id)
                )
              }
            />
          ))}
          {listed.length === 0 ? (
            <li className="px-3 py-8 text-center text-muted-foreground">
              {members.isPending
                ? "Loading members…"
                : members.isError
                  ? `Couldn't load the members. ${errorMessage(members.error)}`
                  : people.length === 0
                    ? "Every active member is already here."
                    : "Nobody matches your search."}
            </li>
          ) : null}
        </ul>
      </div>
      <RankField placement={placement} label="Starting rank" />

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={place.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={place.isPending} disabled={picked.length === 0 || !placement.ready}>
          {picked.length > 1 ? `Add ${picked.length} members` : "Add member"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function PersonOption({
  person,
  checked,
  onChange
}: {
  person: { name: string; username: string; account: { imageUrl: string | null } };
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <li>
      <label htmlFor={id} className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-accent">
        <Checkbox id={id} checked={checked} onCheckedChange={(next) => onChange(next === true)} />
        <MemberAvatar account={person.account} name={person.name} size="sm" />
        <span className="min-w-0 truncate">
          {person.name} <span className="text-muted-foreground">{person.username}</span>
        </span>
      </label>
    </li>
  );
}
