import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardTitle,
  Combobox,
  DepartmentCrest,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  SaveBar,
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
} from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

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
import { useDeleteRank, useRanks, useReorderRanks } from "../../lib/ranks";
import type { DepartmentDetail, DepartmentMember, Rank } from "../../lib/api";
import { BackLink } from "../../components/back-link";
import { MemberLink } from "../../components/member-link";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { RankActionsMenu } from "../ranks/rank-actions-menu";
import { RankFormDialog } from "../ranks/rank-form-dialog";
import { RankLadder } from "../ranks/rank-ladder";
import { memberOption, RankMembers } from "../ranks/rank-members";
import { RankSelect } from "../ranks/rank-select";
import { MemberAvatar } from "../members/member-avatar";
import { MemberStatusIndicator } from "../members/member-status-indicator";
import { archiveConsequence } from "./archive-copy";
import {
  checkDepartment,
  cleanDepartment,
  departmentInput,
  departmentValues,
  DepartmentFields,
  type DepartmentErrors
} from "./department-fields";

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
  return member.membership.displayName ?? member.account.displayName;
}

export function DepartmentDetailPage() {
  const { departmentId } = useParams<{ departmentId: string }>();
  const query = useDepartment(departmentId as string);
  usePageTitle(query.data?.name);

  if (query.isPending) {
    return <LoadingState label="Loading department…" />;
  }
  if (query.isError) {
    return isForbidden(query.error) ? (
      <Forbidden
        requiredPermission="cms.departments.read"
        description="You don't have permission to see this department."
      />
    ) : (
      <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
    );
  }
  return <DepartmentWorkspace department={query.data} />;
}

function DepartmentWorkspace({ department }: { department: DepartmentDetail }) {
  const { viewer } = useCommunityContext();
  // Per-department authority (staff- or rank-derived), resolved by the API.
  const { canManage, canManageMembers, canManageRanks } = department.viewer;
  // Tab selection in the URL: a link to a department's ranks is a thing people send.
  const [tab, setTab] = useSearchParamState("tab", "members");

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/departments">Departments</BackLink>}
        icon={<DepartmentCrest department={department} size="lg" />}
        title={department.name}
        description={department.description ?? undefined}
        actions={
          viewer.canReadAudit ? (
            <Button asChild variant="ghost">
              <Link to={`/settings/activity?objectId=${department.id}`}>View in audit log</Link>
            </Button>
          ) : null
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="members">
            Members <span className="font-normal text-muted-foreground">{department.members.length}</span>
          </TabsTrigger>
          <TabsTrigger value="ranks">
            Ranks <span className="font-normal text-muted-foreground">{department.ranks.length}</span>
          </TabsTrigger>
          {canManage ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="members">
          <MembersTab department={department} canManage={canManageMembers} />
        </TabsContent>

        <TabsContent value="ranks">
          <RanksTab
            department={department}
            canManage={canManageRanks}
            canManageMembers={canManageMembers}
          />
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

interface TabProps {
  department: DepartmentDetail;
  canManage: boolean;
}

function MembersTab({ department, canManage }: TabProps) {
  const { viewer } = useCommunityContext();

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
  const callsigns =
    department.callsignFormat !== null || members.some((member) => member.assignment.callsign);

  return (
    <Card>
      {members.length === 0 ? (
        <EmptyState title="Nobody is in this department yet" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Rank</TableHead>
              {callsigns ? <TableHead>Callsign</TableHead> : null}
              <TableHead>
                <span className="sr-only">Status</span>
              </TableHead>
              {canManage ? (
                <TableHead className="w-px">
                  <span className="sr-only">Actions</span>
                </TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <MemberRow
                key={member.assignment.id}
                member={member}
                department={department}
                callsigns={callsigns}
                canManage={canManage}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {canManage && viewer.canReadMembers ? <AssignMemberControl department={department} /> : null}
    </Card>
  );
}

function MemberRow({
  member,
  department,
  callsigns,
  canManage
}: {
  member: DepartmentMember;
  department: DepartmentDetail;
  /** Whether the roster has a callsign column. */
  callsigns: boolean;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const remove = useRemoveDepartmentMember(department.id);
  const setRank = useSetDepartmentMemberRank(department.id);
  const clearRank = useClearDepartmentMemberRank(department.id);

  const name = assignmentName(member);
  const { rank, membership } = member;
  const robloxUsername = membership.robloxUsername ?? member.account.robloxUsername;
  const isActive = membership.status === "active";

  function handleRankChange(rankId: string | null) {
    const callbacks = {
      onSuccess: () => toast({ title: `Changed ${name}'s rank`, variant: "success" as const }),
      onError: (error: Error) => toast({ title: errorMessage(error), variant: "destructive" as const })
    };
    if (rankId) setRank.mutate({ membershipId: membership.id, rankId }, callbacks);
    else if (rank) clearRank.mutate({ membershipId: membership.id, rankId: rank.id }, callbacks);
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleRemove() {
    await remove.mutateAsync(membership.id);
    toast({ title: `Removed ${name} from ${department.name}`, variant: "success" });
  }

  return (
    <TableRow>
      <TableCell>
        <span className="flex items-center gap-3">
          <MemberAvatar account={member.account} name={name} />
          <span className="whitespace-nowrap leading-[18px]">
            <MemberLink slug={membership.slug} className="font-semibold">
              {name}
            </MemberLink>
            {robloxUsername ? (
              <span className="block text-[13px] text-muted-foreground">{robloxUsername}</span>
            ) : null}
          </span>
        </span>
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <RankSelect
          ranks={department.ranks}
          current={rank}
          onChange={handleRankChange}
          label={`Rank of ${name}`}
          disabled={setRank.isPending || clearRank.isPending}
          readOnly={!canManage || (!isActive && !rank)}
        />
      </TableCell>
      {callsigns ? (
        <TableCell>
          <CallsignCell
            department={department}
            membershipId={membership.id}
            memberName={name}
            current={member.assignment.callsign}
            canManage={canManage}
          />
        </TableCell>
      ) : null}
      <TableCell className="whitespace-nowrap">
        <MemberStatusIndicator status={membership.status} />
      </TableCell>
      {canManage ? (
        <TableCell className="text-right">
          <IconButton
            label={`Remove ${name} from this department`}
            size="sm"
            className="text-muted-foreground"
            loading={remove.isPending}
            onClick={() =>
              confirm({
                title: `Remove ${name} from ${department.name}?`,
                description: `${name} loses their rank and callsign here. They stay a member of the community.`,
                confirmLabel: "Remove from department",
                destructive: true,
                onConfirm: handleRemove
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

/** A callsign, read as text. Clicking it opens an input that saves when you leave it. */
function CallsignCell({
  department: { id: departmentId, callsignFormat: format },
  membershipId,
  memberName,
  current,
  canManage
}: {
  department: DepartmentDetail;
  membershipId: string;
  memberName: string;
  current: string | null;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const mutation = useSetDepartmentMemberCallsign(departmentId);
  /** What's being typed, or null while it's only being read. */
  const [draft, setDraft] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Set when the keyboard ended the edit, so focus goes back to where it was. */
  const refocus = useRef(false);

  useEffect(() => {
    if (draft === null && refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [draft]);

  if (!canManage || !format) {
    return <span className="text-callsign">{current}</span>;
  }

  if (draft === null) {
    return (
      <button
        ref={button}
        type="button"
        aria-label={`Callsign of ${memberName}: ${current ?? "none"}`}
        disabled={mutation.isPending}
        onClick={() => setDraft(current ?? "")}
        className="-ml-2 h-8 whitespace-nowrap rounded px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {mutation.isPending ? (
          <span className="text-callsign">{mutation.variables.callsign}</span>
        ) : current ? (
          <span className="text-callsign">{current}</span>
        ) : (
          <span className="text-muted-foreground">Add callsign</span>
        )}
      </button>
    );
  }

  const typed = draft.trim().toUpperCase();
  const valid = typed === "" || callsignMatchesFormat(typed, format);

  function save() {
    setDraft(null);
    if (typed === (current ?? "")) return;
    if (!valid) {
      toast({
        title: `${typed} doesn't fit ${format}`,
        description: "Each N is a digit.",
        variant: "destructive"
      });
      return;
    }
    mutation.mutate(
      { membershipId, callsign: typed || null },
      {
        onSuccess: () => toast({ title: "Callsign saved", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Input
      autoFocus
      onFocus={(event) => event.target.select()}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          // Or the same key press would land on the button that takes the input's place.
          event.preventDefault();
          refocus.current = true;
          save();
        } else if (event.key === "Escape") {
          refocus.current = true;
          setDraft(null);
        }
      }}
      placeholder={format}
      maxLength={format.length}
      aria-label={`Callsign of ${memberName}`}
      aria-invalid={(draft.length === format.length && !valid) || undefined}
      className="text-callsign -ml-2 h-8 w-28 px-2 uppercase"
    />
  );
}

function AssignMemberControl({ department }: { department: DepartmentDetail }) {
  const { toast } = useToast();
  const members = useMembers({ status: "active" });
  const assign = useAssignDepartmentMember(department.id);
  const [selected, setSelected] = useState("");

  const options = useMemo(() => {
    const assigned = new Set(department.members.map((member) => member.membership.id));
    return (members.data ?? [])
      .filter((member) => !assigned.has(member.id))
      .map((member) => memberOption({ membership: member, account: member.account }));
  }, [members.data, department.members]);

  function handleAssign() {
    if (!selected) return;
    assign.mutate(selected, {
      onSuccess: () => {
        toast({ title: `Added to ${department.name}`, variant: "success" });
        setSelected("");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
      {members.isError ? (
        <p className="text-sm text-destructive">Couldn't load the members. {errorMessage(members.error)}</p>
      ) : (
        <>
          <Combobox
            className="w-full sm:w-72"
            options={options}
            value={selected}
            onChange={setSelected}
            placeholder={members.isPending ? "Loading members…" : "Choose a member"}
            searchPlaceholder="Search members"
            emptyText="Nobody to add"
            disabled={members.isPending}
            aria-label="Member to add to this department"
          />
          <Button variant="secondary" onClick={handleAssign} loading={assign.isPending} disabled={!selected}>
            Add to department
          </Button>
        </>
      )}
    </div>
  );
}

function RanksTab({
  department,
  canManage,
  canManageMembers
}: TabProps & { canManageMembers: boolean }) {
  const { toast } = useToast();
  const { preview } = useCommunityContext();
  const query = useRanks(department.id);
  const reorder = useReorderRanks();
  const remove = useDeleteRank();

  const ranks = useMemo(
    () => (query.data ?? []).slice().sort((a, b) => a.position - b.position),
    [query.data]
  );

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

  if (query.isPending) {
    return <LoadingState label="Loading ranks…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  return (
    <Card>
      {ranks.length === 0 ? (
        <EmptyState title="No ranks yet" />
      ) : (
        <RankLadder
          ranks={ranks}
          canManage={canManage}
          canMove={() => canManage}
          onMove={(rank, direction) => move(ranks.indexOf(rank), direction)}
          members={(rank) => (
            <RankMembers
              rank={rank}
              holders={department.members.filter((member) => member.rank?.id === rank.id)}
              candidates={
                canManageMembers
                  ? department.members.filter((member) => member.membership.status === "active")
                  : undefined
              }
              canManage={canManageMembers}
              lossNote="They stay in the department without a rank, and lose the permissions that come with this one."
            />
          )}
          menu={(rank) => (
            <RankActionsMenu
              rank={rank}
              lockedDepartmentId={department.id}
              canViewAs={preview.canUse}
              viewAsLabel={`${rank.name}, ${department.name}`}
              onDelete={() => handleDelete(rank)}
            />
          )}
        />
      )}
      {canManage ? (
        <div className="border-t border-border px-5 py-3">
          <RankFormDialog
            lockedDepartmentId={department.id}
            trigger={<Button variant="secondary">New rank</Button>}
          />
        </div>
      ) : null}
    </Card>
  );
}

function SettingsTab({ department }: { department: DepartmentDetail }) {
  const { toast } = useToast();
  const mutation = useUpdateDepartment(department.id);
  const { draft, edit, discard, dirty } = useDraft(departmentValues(department));
  useUnsavedChanges(dirty);
  const [errors, setErrors] = useState<DepartmentErrors>({});

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const next = cleanDepartment(draft);
    const problems = checkDepartment(next);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    edit(next);
    mutation.mutate(departmentInput(next), {
      onSuccess: () => toast({ title: "Department saved", variant: "success" })
    });
  }

  return (
    <Stack gap="lg" className="max-w-2xl">
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {mutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't save the department</AlertTitle>
              <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
            </Alert>
          ) : null}
          <Card className="p-5">
            <Stack gap="md">
              <DepartmentFields values={draft} errors={errors} onChange={edit} />
            </Stack>
          </Card>
          <SaveBar
            dirty={dirty}
            saving={mutation.isPending}
            onDiscard={() => {
              discard();
              setErrors({});
            }}
          />
        </Stack>
      </form>

      {department.viewer.canArchive ? (
        <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Archive department</CardTitle>
            <p className="text-sm text-muted-foreground">{archiveConsequence}</p>
          </div>
          <ArchiveDepartmentDialog department={department} />
        </Card>
      ) : null}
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
        toast({ title: `Archived ${department.name}`, variant: "success" });
        navigate("/departments", alreadySaved);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <Button variant="destructive" className="shrink-0 self-start sm:self-auto" onClick={() => setOpen(true)}>
        Archive department
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archive {department.name}?</DialogTitle>
          <DialogDescription>
            {archiveConsequence}
          </DialogDescription>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't archive the department</AlertTitle>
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
