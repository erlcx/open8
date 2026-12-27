import { useMemo, useReducer, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ChevronDown, ChevronUp, History, Plus, Trash2, UserMinus, Users } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Combobox,
  EntityIcon,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast
} from "@openten8/ui";

import {
  useArchiveDepartment,
  useAssignDepartmentMember,
  useClearDepartmentMemberRank,
  useDepartment,
  useRemoveDepartmentMember,
  useSetDepartmentMemberCallsign,
  useSetDepartmentMemberRank,
  useUpdateDepartment
} from "../../lib/departments";
import { useMembers } from "../../lib/members";
import {
  useDeleteRank,
  useDemoteRankMember,
  usePromoteRankMember,
  useRank,
  useRanks,
  useReorderRanks
} from "../../lib/ranks";
import { errorMessage, isForbidden } from "@openten8/api-client";
import {
  api,
  type DepartmentDetail,
  type DepartmentMember,
  type DepartmentRank,
  type Rank,
  type RankMemberAssignment
} from "../../lib/api";
import { CommunityImagePicker } from "@openten8/ui";
import { useConfirm } from "../../lib/use-confirm";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { RankActionsMenu } from "../ranks/rank-actions-menu";
import { RankFormDialog } from "../ranks/rank-form-dialog";
import { MemberAvatar } from "../members/member-avatar";
import { statusBadgeVariant, statusLabel } from "../members/member-status";

const NO_RANK = "__none__";

interface DepartmentSettingsFormState {
  name: string;
  shortName: string;
  callsignFormat: string;
  iconUrl: string | null;
  description: string;
  nameError?: string;
  shortNameError?: string;
}

type DepartmentSettingsFormAction =
  | {
      type: "setField";
      field: "name" | "shortName" | "callsignFormat" | "iconUrl" | "description";
      value: string | null;
    }
  | { type: "setErrors"; nameError?: string; shortNameError?: string }
  | { type: "reset"; department: DepartmentDetail };

function departmentSettingsFormState(department: DepartmentDetail): DepartmentSettingsFormState {
  return {
    name: department.name,
    shortName: department.shortName ?? "",
    callsignFormat: department.callsignFormat ?? "",
    iconUrl: department.iconUrl ?? null,
    description: department.description ?? ""
  };
}

function departmentSettingsFormReducer(
  state: DepartmentSettingsFormState,
  action: DepartmentSettingsFormAction
): DepartmentSettingsFormState {
  switch (action.type) {
    case "setField":
      return { ...state, [action.field]: action.value };
    case "setErrors":
      return { ...state, nameError: action.nameError, shortNameError: action.shortNameError };
    case "reset":
      return departmentSettingsFormState(action.department);
  }
}

/** Whether the settings form holds edits the department itself doesn't have yet. */
function isDirty(form: DepartmentSettingsFormState, department: DepartmentDetail) {
  return (
    form.name !== department.name ||
    form.shortName !== (department.shortName ?? "") ||
    form.callsignFormat !== (department.callsignFormat ?? "") ||
    form.iconUrl !== (department.iconUrl ?? null) ||
    form.description !== (department.description ?? "")
  );
}

function nameOf(displayName: string | null | undefined, accountDisplayName: string | undefined) {
  return displayName ?? accountDisplayName ?? "Unknown member";
}

/** True when a callsign fits the template (each `N` a digit, other chars literal). */
function callsignMatchesFormat(callsign: string, format: string) {
  if (callsign.length !== format.length) return false;
  for (let i = 0; i < format.length; i++) {
    const f = format[i];
    const c = callsign[i];
    if (f === "N") {
      if (c < "0" || c > "9") return false;
    } else if (c !== f) {
      return false;
    }
  }
  return true;
}

function assignmentName(member: DepartmentMember) {
  return nameOf(member.membership.displayName, member.account.displayName);
}

export function DepartmentDetailPage() {
  const { departmentId } = useParams<{ departmentId: string }>();
  const departmentsPath = "/departments";

  const query = useDepartment(departmentId as string);

  return (
    <Stack gap="lg">
      {query.isPending ? (
        <LoadingState label="Loading department…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden
            requiredPermission="cms.departments.read"
            description="You don't have permission to view this department."
          />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <DepartmentWorkspace
          department={query.data}
          departmentsPath={departmentsPath}
        />
      )}
    </Stack>
  );
}

interface WorkspaceProps {
  department: DepartmentDetail;
  departmentsPath: string;
}

function DepartmentWorkspace({ department, departmentsPath }: WorkspaceProps) {
  const { viewer } = useCommunityContext();
  // Per-department authority (staff- or rank-derived), resolved by the API.
  const canManage = department.viewer.canManage;
  const canManageMembers = department.viewer.canManageMembers;
  const canManageRanks = department.viewer.canManageRanks;
  // Tab selection in the URL: a link to a department's ranks is a thing people send.
  const [tab, setTab] = useSearchParamState("tab", "members");

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to={departmentsPath}>Departments</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{department.name}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={
          <span className="flex items-center gap-3">
            <EntityIcon src={department.iconUrl} alt={department.name} className="size-10" />
            <span className="flex items-center gap-2">
              {department.name}
              {department.archivedAt ? <Badge variant="warning">Archived</Badge> : null}
            </span>
          </span>
        }
        description={department.description ?? undefined}
        actions={
          viewer.canReadAudit ? (
            <Button asChild variant="ghost" size="sm">
              <Link to={`/audit?objectId=${department.id}`}>
                <History aria-hidden />
                View in audit log
              </Link>
            </Button>
          ) : null
        }
      />

      <DepartmentStats department={department} />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="members">Members</TabsTrigger>
          <TabsTrigger value="ranks">Ranks</TabsTrigger>
          {canManage ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="members">
          <MembersTab department={department} canManage={canManageMembers} />
        </TabsContent>

        <TabsContent value="ranks">
          <RanksTab department={department} canManage={canManageRanks} />
        </TabsContent>

        {/* `forceMount`: the settings form holds an unsaved draft in local state,
            and Radix unmounts inactive tab content. */}
        {canManage ? (
          <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
            <SettingsTab department={department} />
          </TabsContent>
        ) : null}
      </Tabs>
    </Stack>
  );
}

/** Compact at-a-glance signal row — replaces the old "Overview" tab of empty cards. */
function DepartmentStats({ department }: { department: DepartmentDetail }) {
  const { membership } = useCommunityContext();
  const myCallsign =
    department.members.find((member) => member.membership.id === membership.id)?.assignment.callsign ?? null;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      {department.shortName ? <Badge variant="neutral">{department.shortName}</Badge> : null}
      <span className="text-muted-foreground">
        <span className="font-medium text-foreground">{department.members.length}</span> personnel
      </span>
      <span className="text-muted-foreground">
        <span className="font-medium text-foreground">{department.ranks.length}</span> ranks
      </span>
      <span className="text-muted-foreground">
        Callsign <span className="font-mono text-foreground">{myCallsign ?? "—"}</span>
      </span>
    </div>
  );
}

interface TabProps {
  department: DepartmentDetail;
  canManage: boolean;
}

function MembersTab({ department, canManage }: TabProps) {
  const assignedIds = useMemo(
    () => new Set(department.members.map((member) => member.membership.id)),
    [department.members]
  );

  // Show senior ranks first, then unranked members.
  const members = useMemo(
    () =>
      department.members.slice().sort((a, b) => {
        const ap = a.rank?.position ?? Number.POSITIVE_INFINITY;
        const bp = b.rank?.position ?? Number.POSITIVE_INFINITY;
        if (ap !== bp) return ap - bp;
        return assignmentName(a).localeCompare(assignmentName(b));
      }),
    [department.members]
  );

  return (
    <Stack gap="md">
      {members.length === 0 ? (
        <EmptyState
          icon={<Users aria-hidden />}
          title="No personnel yet"
          description={
            canManage
              ? "Assign an active member below to start this department's roster."
              : "Members assigned to this department will show up here."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Callsign</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Rank</TableHead>
                {canManage ? <TableHead className="w-px text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => (
                <MemberRow
                  key={member.assignment.id}
                  member={member}
                  departmentId={department.id}
                  ranks={department.ranks}
                  callsignFormat={department.callsignFormat}
                  canManage={canManage}
                />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {canManage ? (
        <AssignMemberControl
          departmentId={department.id}
          assignedMembershipIds={assignedIds}
        />
      ) : null}
    </Stack>
  );
}

function MemberRow({
  member,
  departmentId,
  ranks,
  callsignFormat,
  canManage
}: {
  member: DepartmentMember;
  departmentId: string;
  ranks: DepartmentRank[];
  callsignFormat: string | null;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const remove = useRemoveDepartmentMember(departmentId);
  const setRank = useSetDepartmentMemberRank(departmentId);
  const clearRank = useClearDepartmentMemberRank(departmentId);

  const name = assignmentName(member);
  const robloxUsername = member.membership.robloxUsername ?? member.account.robloxUsername;
  const isActive = member.membership.status === "active";
  const currentRankId = member.rank?.id ?? null;
  const rankBusy = setRank.isPending || clearRank.isPending;

  function handleRankChange(value: string) {
    if (value === (currentRankId ?? NO_RANK)) return;
    if (value === NO_RANK) {
      if (!currentRankId) return;
      clearRank.mutate(
        { membershipId: member.membership.id, rankId: currentRankId },
        {
          onSuccess: () => toast({ title: `Removed ${name}'s rank`, variant: "success" }),
          onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
        }
      );
      return;
    }
    setRank.mutate(
      { membershipId: member.membership.id, rankId: value },
      {
        onSuccess: () => toast({ title: `${name}'s rank updated`, variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleKick() {
    await remove.mutateAsync(member.membership.id);
    toast({ title: `Removed ${name} from department`, variant: "success" });
  }

  return (
    <TableRow>
      <TableCell>
        <span className="flex items-center gap-3">
          <MemberAvatar account={member.account} name={name} size="sm" />
          <span className="min-w-0">
            <Link
              to={`/members/${member.membership.slug}`}
              className="font-medium text-foreground hover:underline"
            >
              {name}
            </Link>
            {robloxUsername ? (
              <span className="block text-xs text-muted-foreground">@{robloxUsername}</span>
            ) : null}
          </span>
        </span>
      </TableCell>
      <TableCell>
        <CallsignCell
          key={member.assignment.callsign ?? ""}
          departmentId={departmentId}
          membershipId={member.membership.id}
          current={member.assignment.callsign}
          format={callsignFormat}
          canManage={canManage}
        />
      </TableCell>
      <TableCell>
        <Badge variant={statusBadgeVariant[member.membership.status]}>
          {statusLabel[member.membership.status]}
        </Badge>
      </TableCell>
      <TableCell>
        <DepartmentMemberRankControl
          canManage={canManage}
          ranks={ranks}
          currentRankId={currentRankId}
          currentRankName={member.rank?.name ?? null}
          memberName={name}
          isActive={isActive}
          rankBusy={rankBusy}
          onRankChange={handleRankChange}
        />
      </TableCell>
      {canManage ? (
        <TableCell className="text-right">
          <IconButton
            label={`Remove ${name} from department`}
            size="sm"
            variant="ghost"
            loading={remove.isPending}
            onClick={() =>
              confirm({
                title: `Remove ${name} from this department?`,
                description: `${name} loses their place on this roster and any rank they hold here. They stay a member of the community.`,
                confirmLabel: "Remove from department",
                destructive: true,
                onConfirm: handleKick
              })
            }
          >
            <Trash2 />
          </IconButton>
          {dialog}
        </TableCell>
      ) : null}
    </TableRow>
  );
}

function DepartmentMemberRankControl({
  canManage,
  ranks,
  currentRankId,
  currentRankName,
  memberName,
  isActive,
  rankBusy,
  onRankChange
}: {
  canManage: boolean;
  ranks: DepartmentRank[];
  currentRankId: string | null;
  currentRankName: string | null;
  memberName: string;
  isActive: boolean;
  rankBusy: boolean;
  onRankChange: (value: string) => void;
}) {
  if (!canManage) {
    return <Badge variant="outline">{currentRankName ?? "No rank"}</Badge>;
  }
  if (ranks.length === 0) {
    return <span className="text-xs text-muted-foreground">No ranks defined</span>;
  }
  return (
    <Select
      value={currentRankId ?? NO_RANK}
      onValueChange={onRankChange}
      disabled={rankBusy || (!isActive && !currentRankId)}
    >
      <SelectTrigger className="h-8 w-44" aria-label={`Rank for ${memberName}`}>
        <SelectValue placeholder="No rank" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_RANK}>No rank</SelectItem>
        {ranks.map((rank) => (
          <SelectItem key={rank.id} value={rank.id}>
            <span className="flex min-w-0 items-center gap-2">
              <EntityIcon src={rank.iconUrl} alt="" className="size-5 shrink-0" />
              <span className="truncate">{rank.name}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function CallsignCell({
  departmentId,
  membershipId,
  current,
  format,
  canManage
}: {
  departmentId: string;
  membershipId: string;
  current: string | null;
  format: string | null;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const mutation = useSetDepartmentMemberCallsign(departmentId);
  const [draft, setDraft] = useState(current ?? "");

  if (!canManage) {
    return <span className="font-mono text-sm text-foreground">{current ?? "—"}</span>;
  }
  if (!format) {
    return <span className="text-xs text-muted-foreground">No format</span>;
  }

  const normalized = draft.trim().toUpperCase();
  const changed = normalized !== (current ?? "");
  const valid = normalized === "" || callsignMatchesFormat(normalized, format);

  function save() {
    if (!changed) return;
    if (!valid) {
      toast({ title: `Callsign must match ${format}`, variant: "destructive" });
      setDraft(current ?? "");
      return;
    }
    mutation.mutate(
      { membershipId, callsign: normalized || null },
      {
        onSuccess: () => toast({ title: "Callsign saved", variant: "success" }),
        onError: (error) => {
          toast({ title: errorMessage(error), variant: "destructive" });
          setDraft(current ?? "");
        }
      }
    );
  }

  return (
    <Input
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          setDraft(current ?? "");
          event.currentTarget.blur();
        }
      }}
      placeholder={format}
      disabled={mutation.isPending}
      aria-label="Callsign"
      className={`h-8 w-28 font-mono uppercase ${changed && !valid ? "border-destructive" : ""}`}
    />
  );
}

function AssignMemberControl({
  departmentId,
  assignedMembershipIds
}: {
  departmentId: string;
  assignedMembershipIds: Set<string>;
}) {
  const { toast } = useToast();
  const membersQuery = useMembers({ status: "active" });
  const assign = useAssignDepartmentMember(departmentId);
  const [selected, setSelected] = useState("");

  const options = useMemo(
    () =>
      (membersQuery.data ?? []).reduce<{ value: string; label: string; iconUrl: string | null }[]>((items, m) => {
        if (assignedMembershipIds.has(m.id)) return items;

        const name = nameOf(m.displayName, m.account.displayName);
        const username = m.robloxUsername ?? m.account.robloxUsername;
        items.push({ value: m.id, label: username ? `${name} (@${username})` : name, iconUrl: m.account.imageUrl });
        return items;
      }, []),
    [membersQuery.data, assignedMembershipIds]
  );

  function handleAssign() {
    if (!selected) return;
    assign.mutate(selected, {
      onSuccess: () => {
        toast({ title: "Member assigned", variant: "success" });
        setSelected("");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  if (membersQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't load members to assign</AlertTitle>
        <AlertDescription>{errorMessage(membersQuery.error)}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Combobox
        className="w-full sm:w-72"
        options={options}
        value={selected}
        onChange={setSelected}
        placeholder={membersQuery.isPending ? "Loading members…" : "Add an active member"}
        searchPlaceholder="Search members"
        emptyText="No eligible members"
        disabled={membersQuery.isPending}
        aria-label="Select a member to assign to this department"
      />
      <Button onClick={handleAssign} loading={assign.isPending} disabled={!selected}>
        Assign member
      </Button>
    </div>
  );
}

function RanksTab({ department, canManage }: TabProps) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const { preview } = useCommunityContext();
  const ranksQuery = useRanks(department.id);
  const reorder = useReorderRanks();
  const remove = useDeleteRank();

  const ranks = useMemo(
    () => (ranksQuery.data ?? []).slice().sort((a, b) => a.position - b.position),
    [ranksQuery.data]
  );

  // How many people hold each rank, read off the roster we already have — the
  // ladder's shape is the thing you come to this table to see, and it was only
  // legible by opening all five drawers one at a time.
  const headcount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const member of department.members) {
      if (member.rank) counts.set(member.rank.id, (counts.get(member.rank.id) ?? 0) + 1);
    }
    return counts;
  }, [department.members]);

  function move(index: number, direction: -1 | 1) {
    const next = ranks.slice();
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    reorder.mutate(
      next.map((rank, position) => ({ rankId: rank.id, position })),
      { onError: (error) => toast({ title: errorMessage(error), variant: "destructive" }) }
    );
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDelete(rank: Rank) {
    await remove.mutateAsync(rank.id);
    toast({ title: `Deleted ${rank.name}`, variant: "success" });
  }

  if (ranksQuery.isPending) {
    return <LoadingState label="Loading ranks…" />;
  }
  if (ranksQuery.isError) {
    return <ErrorState description={errorMessage(ranksQuery.error)} onRetry={() => ranksQuery.refetch()} />;
  }

  return (
    <Stack gap="md">
      {ranks.length === 0 ? (
        <EmptyState
          icon={<Users aria-hidden />}
          title="No ranks yet"
          description={
            canManage
              ? "Add a rank to build this department's chain of command."
              : "This department has no ranks defined."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Authority</TableHead>
                <TableHead>Members</TableHead>
                {canManage ? <TableHead className="w-px text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ranks.map((rank, index) => (
                <TableRow key={rank.id}>
                  <TableCell>
                    <span className="flex items-center gap-3">
                      <EntityIcon src={rank.iconUrl} alt={rank.name} />
                      <span>
                        <span className="font-mono text-xs text-muted-foreground">{index + 1}.</span>{" "}
                        <span className="font-medium text-foreground">{rank.name}</span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {/*
                        An Administrator rank carries every permission its scope
                        allows and stores none explicitly — reading the list alone
                        would report the department's most powerful rank as "None".
                      */}
                      {rank.isAdmin ? (
                        <Badge variant="success">Administrator</Badge>
                      ) : rank.permissions.length > 0 ? (
                        <Badge variant="primary">
                          {rank.permissions.length} {rank.permissions.length === 1 ? "permission" : "permissions"}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">None</span>
                      )}
                      {rank.isAdmin || rank.permissions.some((key) => key.startsWith("cad.")) ? (
                        <Badge variant="info">CAD</Badge>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell>
                    <RankMembersDrawer
                      rank={rank}
                      count={headcount.get(rank.id) ?? 0}
                      departmentMembers={department.members}
                      canManage={canManage}
                    />
                  </TableCell>
                  {canManage ? (
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <IconButton
                          label={`Move ${rank.name} up`}
                          size="sm"
                          variant="ghost"
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          <ChevronUp />
                        </IconButton>
                        <IconButton
                          label={`Move ${rank.name} down`}
                          size="sm"
                          variant="ghost"
                          disabled={index === ranks.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <ChevronDown />
                        </IconButton>
                        <RankActionsMenu
                          rank={rank}
                          lockedDepartmentId={department.id}
                          canViewAs={preview.canUse}
                          viewAsLabel={`${department.name} · ${rank.name}`}
                          onDelete={() => handleDelete(rank)}
                        />
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {canManage ? (
        <RankFormDialog
          lockedDepartmentId={department.id}
          trigger={
            <Button variant="outline" size="sm" className="self-start">
              <Plus aria-hidden />
              Add rank
            </Button>
          }
        />
      ) : null}
    </Stack>
  );
}

function RankMembersDrawer({
  rank,
  count,
  departmentMembers,
  canManage
}: {
  rank: Rank;
  /** How many members hold this rank — shown on the trigger, not just inside. */
  count: number;
  departmentMembers: DepartmentMember[];
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Users aria-hidden />
        Members
        <span className="ml-0.5 tabular-nums text-muted-foreground">{count}</span>
      </Button>
      <DrawerContent className="overflow-y-auto">
        <DrawerHeader>
          <DrawerTitle>{rank.name}</DrawerTitle>
          <DrawerDescription>Members holding this rank in the department.</DrawerDescription>
        </DrawerHeader>
        {open ? (
          <RankRoster
            rank={rank}
            departmentMembers={departmentMembers}
            canManage={canManage}
          />
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

function RankRoster({
  rank,
  departmentMembers,
  canManage
}: {
  rank: Rank;
  departmentMembers: DepartmentMember[];
  canManage: boolean;
}) {
  const query = useRank(rank.id);
  const assignedIds = useMemo(
    () => new Set((query.data?.members ?? []).map((member) => member.membership.id)),
    [query.data]
  );

  if (query.isPending) {
    return <LoadingState label="Loading members…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  return (
    <Stack gap="md">
      {query.data.members.length === 0 ? (
        <EmptyState
          icon={<Users aria-hidden />}
          title="Nobody holds this rank"
          description={
            canManage
              ? "Assign a department member below to put them at this rank."
              : "Members promoted to this rank will show up here."
          }
        />
      ) : (
        <Stack gap="sm">
          {query.data.members.map((member) => (
            <RankMemberRow
              key={member.assignment.id}
              member={member}
              rankId={rank.id}
              canManage={canManage}
            />
          ))}
        </Stack>
      )}

      {canManage ? (
        <PromoteControl
          rankId={rank.id}
          departmentMembers={departmentMembers}
          assignedMembershipIds={assignedIds}
        />
      ) : null}
    </Stack>
  );
}

function RankMemberRow({
  member,
  rankId,
  canManage
}: {
  member: RankMemberAssignment;
  rankId: string;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const mutation = useDemoteRankMember(rankId);
  const name = nameOf(member.membership.displayName, member.account.displayName);

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDemote() {
    await mutation.mutateAsync(member.membership.id);
    toast({ title: `Removed ${name} from rank`, variant: "success" });
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      <span className="min-w-0">
        <Link
          to={`/members/${member.membership.slug}`}
          className="text-sm font-medium text-foreground hover:underline"
        >
          {name}
        </Link>
        {member.account.robloxUsername ? (
          <span className="ml-2 text-xs text-muted-foreground">@{member.account.robloxUsername}</span>
        ) : null}
      </span>
      {canManage ? (
        <IconButton
          label={`Remove ${name} from rank`}
          size="sm"
          loading={mutation.isPending}
          onClick={() =>
            confirm({
              title: `Remove ${name} from this rank?`,
              description: `${name} keeps their place in the department but loses this rank and the permissions that come with it.`,
              confirmLabel: "Remove from rank",
              destructive: true,
              onConfirm: handleDemote
            })
          }
        >
          <UserMinus />
        </IconButton>
      ) : null}
      {dialog}
    </div>
  );
}

function PromoteControl({
  rankId,
  departmentMembers,
  assignedMembershipIds
}: {
  rankId: string;
  departmentMembers: DepartmentMember[];
  assignedMembershipIds: Set<string>;
}) {
  const { toast } = useToast();
  const promote = usePromoteRankMember(rankId);
  const [selected, setSelected] = useState("");

  const options = useMemo(
    () =>
      departmentMembers.reduce<{ value: string; label: string; iconUrl: string | null }[]>((items, member) => {
        if (member.membership.status !== "active" || assignedMembershipIds.has(member.membership.id)) {
          return items;
        }

        const name = assignmentName(member);
        const username = member.membership.robloxUsername ?? member.account.robloxUsername;
        items.push({
          value: member.membership.id,
          label: username ? `${name} (@${username})` : name,
          iconUrl: member.account.imageUrl
        });
        return items;
      }, []),
    [departmentMembers, assignedMembershipIds]
  );

  function handlePromote() {
    if (!selected) return;
    promote.mutate(selected, {
      onSuccess: () => {
        toast({ title: "Member assigned to rank", variant: "success" });
        setSelected("");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Combobox
        className="w-full sm:w-64"
        options={options}
        value={selected}
        onChange={setSelected}
        placeholder="Assign a department member"
        searchPlaceholder="Search members"
        emptyText="No eligible department members"
        aria-label="Select a department member to assign to this rank"
      />
      <Button onClick={handlePromote} loading={promote.isPending} disabled={!selected}>
        Assign
      </Button>
    </div>
  );
}

function SettingsTab({ department }: { department: DepartmentDetail; }) {
  const { toast } = useToast();
  const mutation = useUpdateDepartment(department.id);
  const [form, dispatch] = useReducer(departmentSettingsFormReducer, department, departmentSettingsFormState);

  const dirty = isDirty(form, department);

  /*
    This form used to be remounted on `key={department.updatedAt}`, so any
    concurrent mutation on the department — a rank reorder, a callsign edit —
    wiped whatever was half-typed here. Track the department we rendered against
    instead, and adopt a newer one only when the form has nothing to lose.
  */
  const [base, setBase] = useState(department);
  if (base !== department) {
    setBase(department);
    if (!isDirty(form, base)) dispatch({ type: "reset", department });
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = form.name.trim();
    const trimmedShortName = form.shortName.trim();
    dispatch({
      type: "setErrors",
      nameError: trimmedName.length < 2 ? "Enter a department name (at least 2 characters)." : undefined,
      shortNameError: trimmedShortName.length < 1 ? "Enter a short name." : undefined
    });
    if (trimmedName.length < 2 || trimmedShortName.length < 1) {
      return;
    }

    mutation.mutate(
      {
        name: trimmedName,
        shortName: trimmedShortName,
        callsignFormat: form.callsignFormat.trim().toUpperCase() || null,
        iconUrl: form.iconUrl,
        description: form.description.trim() || null
      },
      { onSuccess: () => toast({ title: "Department updated", variant: "success" }) }
    );
  }

  return (
    <Stack gap="lg">
      <Card>
        <CardHeader>
          <CardTitle>Department settings</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} noValidate>
            <Stack gap="md">
              {mutation.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't save department</AlertTitle>
                  <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
                </Alert>
              ) : null}

              <Field required error={form.nameError}>
                <FieldLabel>Name</FieldLabel>
                <FieldControl>
                  <Input
                    value={form.name}
                    onChange={(event) => dispatch({ type: "setField", field: "name", value: event.target.value })}
                    placeholder="Liberty State Police"
                    maxLength={120}
                    required
                  />
                </FieldControl>
              </Field>

              <Field>
                <FieldLabel>Icon</FieldLabel>
                <CommunityImagePicker
                  api={api}
                  scope="department_icon"
                  value={form.iconUrl}
                  onChange={(value) => dispatch({ type: "setField", field: "iconUrl", value: value ?? "" })}
                />
                <FieldDescription>Shown across the CMS.</FieldDescription>
              </Field>

              <Field required error={form.shortNameError}>
                <FieldLabel>Short name</FieldLabel>
                <FieldControl>
                  <Input
                    value={form.shortName}
                    onChange={(event) =>
                      dispatch({ type: "setField", field: "shortName", value: event.target.value })
                    }
                    placeholder="LSP"
                    maxLength={24}
                    required
                  />
                </FieldControl>
                <FieldDescription>Shown in compact UI and used as the department's URL.</FieldDescription>
              </Field>

              <Field>
                <FieldLabel>Callsign format</FieldLabel>
                <FieldControl>
                  <Input
                    value={form.callsignFormat}
                    onChange={(event) =>
                      dispatch({ type: "setField", field: "callsignFormat", value: event.target.value })
                    }
                    placeholder="1L-NN"
                    maxLength={32}
                    className="font-mono"
                  />
                </FieldControl>
                <FieldDescription>
                  Each <span className="font-mono">N</span> becomes a digit; other characters stay fixed.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel>Description</FieldLabel>
                <FieldControl>
                  <Textarea
                    value={form.description}
                    onChange={(event) =>
                      dispatch({ type: "setField", field: "description", value: event.target.value })
                    }
                    rows={3}
                    maxLength={1000}
                    placeholder="Statewide patrol and traffic enforcement."
                  />
                </FieldControl>
              </Field>

              <div className="flex justify-end">
                <Button type="submit" loading={mutation.isPending} disabled={!dirty}>
                  Save changes
                </Button>
              </div>
            </Stack>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Danger zone</CardTitle>
        </CardHeader>
        <CardContent>
          {department.archivedAt ? (
            <Alert variant="warning">
              <AlertTitle>This department is archived</AlertTitle>
              <AlertDescription>It no longer shows in the active department list.</AlertDescription>
            </Alert>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                Archiving hides this department from the active list.
              </p>
              <ArchiveDepartmentDialog department={department} />
            </div>
          )}
        </CardContent>
      </Card>
    </Stack>
  );
}

function ArchiveDepartmentDialog({
  department
}: {
  department: DepartmentDetail;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const mutation = useArchiveDepartment(department.id);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  function close() {
    setOpen(false);
    setReason("");
    mutation.reset();
  }

  function handleArchive() {
    mutation.mutate(reason.trim() || undefined, {
      onSuccess: () => {
        toast({ title: `${department.name} archived`, variant: "success" });
        navigate("/departments");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        Archive
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archive {department.name}?</DialogTitle>
          <DialogDescription>
            Archiving hides the department from the active list. Add a reason for the audit log.
          </DialogDescription>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't archive department</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <Field>
          <FieldLabel>Reason</FieldLabel>
          <FieldControl>
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Merged into Highway Patrol"
              autoFocus
            />
          </FieldControl>
        </Field>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" loading={mutation.isPending} onClick={handleArchive}>
            Archive department
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
