import { useState } from "react";
import { Link } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import {
  Button,
  Card,
  CardTitle,
  DepartmentCrest,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { ListedRank, MemberDetail } from "../../lib/api";
import { useDepartments, useRemoveDepartmentMember } from "../../lib/departments";
import { useRanks } from "../../lib/ranks";
import { useConfirm } from "../../lib/use-confirm";
import { useCommunityContext } from "../communities/community-layout";
import { CallsignCell } from "../departments/callsign-cell";
import { RankSelect } from "../ranks/rank-select";
import { useChangeRank } from "../ranks/use-change-rank";
import { PlaceDialog, type Placeable } from "./place-dialog";

const rowClass =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 pl-5 pr-3 text-sm sm:grid-cols-[minmax(0,1fr)_12rem_7rem_2rem]";

type HeldRank = MemberDetail["ranks"][number]["rank"];

/**
 * Where someone serves, at what rank, and their staff rank. Only active members can be given
 * anything, but whatever they have can be taken away.
 */
export function MemberDepartmentsCard({ member, name }: { member: MemberDetail; name: string }) {
  const { viewer } = useCommunityContext();
  // The ranks and departments to choose from take reading departments.
  const canManage = viewer.canManageMembers && viewer.canReadDepartments;
  const ranks = useRanks(undefined, { enabled: canManage });
  const departments = useDepartments({ enabled: canManage });
  const [placing, setPlacing] = useState<Placeable[]>([]);
  const isActive = member.status === "active";

  const giveable = (departmentId: string | null) =>
    isActive ? (ranks.data ?? []).filter((rank) => rank.departmentId === departmentId && rank.canGive) : [];
  const rankIn = (departmentId: string | null) =>
    member.ranks.find(({ rank }) => rank.departmentId === departmentId && !rank.systemKey)?.rank ?? null;

  const isOwner = member.ranks.some(({ rank }) => rank.systemKey === "owner");
  const staffRank = rankIn(null);
  const canAdd = canManage && isActive && (departments.data ?? []).length > member.departments.length;

  return (
    <Card>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-4">
        <CardTitle>Departments and ranks</CardTitle>
        {canAdd ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setPlacing([
                {
                  id: member.id,
                  name,
                  departments: member.departments.map(({ department }) => ({
                    id: department.id,
                    rank: rankIn(department.id)
                  }))
                }
              ])
            }
          >
            Add to a department
          </Button>
        ) : null}
      </div>
      {ranks.isError ? (
        <p className="px-5 pb-3 text-sm text-destructive">Couldn't load the ranks. {errorMessage(ranks.error)}</p>
      ) : null}
      <ul className="divide-y divide-border border-t border-border">
        {member.departments.map(({ assignment, department }) => (
          <DepartmentRow
            key={department.id}
            member={{ id: member.id, name }}
            department={department}
            callsign={assignment.callsign}
            current={rankIn(department.id)}
            ranks={giveable(department.id)}
            allRanks={ranks.data ?? []}
            canManage={canManage}
            isActive={isActive}
          />
        ))}
        {member.departments.length === 0 ? (
          <li className="px-5 py-3 text-sm text-muted-foreground">Not in a department.</li>
        ) : null}
        {isOwner || staffRank || (canManage && giveable(null).length > 0) ? (
          <StaffRankRow
            member={{ id: member.id, name }}
            isOwner={isOwner}
            current={staffRank}
            ranks={giveable(null)}
            allRanks={ranks.data ?? []}
            canManage={canManage}
          />
        ) : null}
      </ul>
      {canManage && !isActive ? (
        <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">
          Only active members can be given departments and ranks.
        </p>
      ) : null}
      <PlaceDialog members={placing} onClose={() => setPlacing([])} />
    </Card>
  );
}

function StaffRankRow({
  member,
  isOwner,
  current,
  ranks,
  allRanks,
  canManage
}: {
  member: { id: string; name: string };
  isOwner: boolean;
  current: HeldRank | null;
  ranks: ListedRank[];
  allRanks: ListedRank[];
  canManage: boolean;
}) {
  const { change, isPending } = useChangeRank(allRanks);
  return (
    <li className={rowClass}>
      <span className="font-semibold">Staff rank</span>
      <div className="col-start-1 min-w-0 sm:col-start-auto">
        {isOwner ? (
          "Owner"
        ) : (
          <RankSelect
            ranks={ranks}
            current={current}
            empty="No staff rank"
            onChange={(rank) => void change(member, current, rank)}
            label="Staff rank"
            disabled={isPending}
            readOnly={!canManage}
          />
        )}
      </div>
    </li>
  );
}

function DepartmentRow({
  member,
  department,
  callsign,
  current,
  ranks,
  allRanks,
  canManage,
  isActive
}: {
  member: { id: string; name: string };
  department: MemberDetail["departments"][number]["department"];
  callsign: string | null;
  current: HeldRank | null;
  /** The ones the viewer may give here. */
  ranks: ListedRank[];
  allRanks: ListedRank[];
  canManage: boolean;
  isActive: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const remove = useRemoveDepartmentMember(department.id);
  const { change, isPending } = useChangeRank(allRanks);

  // Errors propagate: the question stays open and reports them.
  async function handleRemove() {
    await remove.mutateAsync(member.id);
    toast({ title: `Removed ${member.name} from ${department.name}`, variant: "success" });
  }

  return (
    <li className={rowClass}>
      <Link
        to={`/departments/${department.slug}`}
        className="group flex min-w-0 items-center gap-3 rounded-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <DepartmentCrest department={department} />
        <span className="group-hover:underline">{department.name}</span>
      </Link>
      <div className="col-start-1 min-w-0 pl-11 sm:col-start-auto sm:pl-0">
        <RankSelect
          ranks={ranks}
          current={current}
          onChange={(rank) => void change(member, current, rank)}
          label={`Rank in ${department.name}`}
          disabled={isPending}
          readOnly={!canManage}
        />
      </div>
      <div className="col-start-1 pl-11 empty:hidden sm:col-start-auto sm:pl-0">
        {callsign || (canManage && isActive && department.callsignFormat) ? (
          <CallsignCell
            department={department}
            membershipId={member.id}
            memberName={member.name}
            current={callsign}
            canManage={canManage && isActive}
          />
        ) : null}
      </div>
      {canManage ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              className="col-start-2 row-start-1 text-muted-foreground sm:col-start-auto sm:row-start-auto"
              label={`Actions for ${department.name}`}
              size="sm"
            >
              <MoreHorizontal />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              destructive
              onSelect={() =>
                confirm({
                  title: `Remove ${member.name} from ${department.name}?`,
                  description: "They lose their rank and callsign there. They stay a member of the community.",
                  confirmLabel: "Remove from department",
                  destructive: true,
                  onConfirm: handleRemove
                })
              }
            >
              Remove from department
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {dialog}
    </li>
  );
}
