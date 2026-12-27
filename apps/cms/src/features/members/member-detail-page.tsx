import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Award, History, ScrollText, ShieldAlert, Trash2 } from "lucide-react";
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
  DescriptionItem,
  DescriptionList,
  EmptyState,
  EntityIcon,
  ErrorState,
  Field,
  FieldControl,
  Forbidden,
  IconButton,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Timeline,
  TimelineItem,
  useToast
} from "@open8/ui";

import {
  useAssignMemberDepartment,
  useClearMemberRank,
  useMember,
  useMemberHistory,
  useRemoveMemberDepartment,
  useSetMemberRank,
  useUpdateMemberNotes
} from "../../lib/members";
import { useDepartments } from "../../lib/departments";
import { useRanks } from "../../lib/ranks";
import { errorMessage, isForbidden } from "@open8/api-client";
import { api, type Department, type MemberDetail, type Rank } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/format";
import { invalidateCommunity } from "../../lib/query-keys";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { MemberDiscordCard } from "./member-discord-card";
import { MemberActionsMenu } from "./member-actions";
import { MemberAvatar } from "./member-avatar";
import {
  humanize,
  readApplicationHistory,
  readCertifications,
  readInfractions
} from "./member-json";
import { memberActionLabel, statusBadgeVariant, statusLabel } from "./member-status";

export function MemberDetailPage() {
  const { community, viewer } = useCommunityContext();
  const { membershipId } = useParams<{ membershipId: string }>();
  const membersPath = "/members";

  const query = useMember(membershipId as string);
  usePageTitle(query.data && (query.data.displayName ?? query.data.account.displayName));

  return (
    <Stack gap="lg">
      {query.isPending ? (
        <LoadingState label="Loading member…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden
            requiredPermission="cms.members.read"
            description="You don't have permission to view this member."
          />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <MemberDetailContent
          member={query.data}
          membersPath={membersPath}
          canManage={viewer.canManageMembers}
          isOwner={query.data.accountId === community.ownerAccountId}
        />
      )}
    </Stack>
  );
}

interface MemberDetailContentProps {
  member: MemberDetail;
  membersPath: string;
  canManage: boolean;
  isOwner: boolean;
}

function MemberDetailContent({
  member,
  membersPath,
  canManage,
  isOwner
}: MemberDetailContentProps) {
  const { viewer } = useCommunityContext();
  const name = member.displayName ?? member.account.displayName;
  // Nobody but the owner gets to read, or write, the staff notes about themselves.
  const showNotes =
    member.notes !== undefined && (viewer.isOwner || member.accountId !== viewer.accountId);

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to={membersPath}>Members</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{name}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={
          <span className="flex items-center gap-3">
            <MemberAvatar account={member.account} name={name} size="lg" />
            <span className="flex items-center gap-2">
              {name}
              <Badge variant={statusBadgeVariant[member.status]}>{statusLabel[member.status]}</Badge>
              {isOwner ? <Badge variant="primary">Owner</Badge> : null}
            </span>
          </span>
        }
        description={
          (member.robloxUsername ?? member.account.robloxUsername)
            ? `@${member.robloxUsername ?? member.account.robloxUsername}`
            : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {viewer.canReadAudit ? (
              <Button asChild variant="ghost" size="sm">
                <Link to={`/audit?objectId=${member.id}`}>
                  <History aria-hidden />
                  View in audit log
                </Link>
              </Button>
            ) : null}
            {canManage && !isOwner ? (
              <MemberActionsMenu
                membershipId={member.id}
                status={member.status}
                memberName={name}
              />
            ) : null}
          </div>
        }
      />

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {showNotes ? <TabsTrigger value="notes">Notes</TabsTrigger> : null}
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <Stack gap="lg">
            <MemberMetaStrip member={member} />
            <MemberDepartmentsCard member={member} />
            <MemberCertificationsCard member={member} />
            <MemberInfractionsCard member={member} />
            <MemberApplicationsCard member={member} />
            <MemberDiscordCard member={member} />
          </Stack>
        </TabsContent>

        {/* `forceMount`: the notes draft lives in local state, and Radix unmounts
            inactive tab content — switching to History threw it away. */}
        {showNotes ? (
          <TabsContent value="notes" forceMount className="data-[state=inactive]:hidden">
            <NotesCard member={member} canManage={canManage} />
          </TabsContent>
        ) : null}

        <TabsContent value="history">
          <MemberHistoryCard membershipId={member.id} />
        </TabsContent>
      </Tabs>
    </Stack>
  );
}

/**
 * A member's community rank is the one department-less rank they hold that isn't
 * a system rank — the same predicate the editable control below uses, so the
 * strip and the card can never disagree about who someone is.
 */
function communityRankOf(member: MemberDetail) {
  return member.ranks.find((r) => r.rank.departmentId === null && !r.rank.systemKey)?.rank ?? null;
}

/** Slim identity strip with the member's community rank (their place in the hierarchy). */
function MemberMetaStrip({ member }: { member: MemberDetail }) {
  const isCommunityOwner = member.ranks.some((r) => r.rank.systemKey === "owner");
  const communityRank = isCommunityOwner ? "Owner" : communityRankOf(member)?.name ?? "Everyone";
  return (
    <DescriptionList className="sm:grid-cols-4">
      <DescriptionItem term="Roblox ID">
        <span className="font-mono">{member.robloxUserId ?? member.account.robloxUserId ?? "—"}</span>
      </DescriptionItem>
      <DescriptionItem term="Joined">{formatDate(member.joinedAt)}</DescriptionItem>
      <DescriptionItem term="Added">{formatDate(member.createdAt)}</DescriptionItem>
      <DescriptionItem term="Community rank">
        <Badge variant="outline">{communityRank}</Badge>
      </DescriptionItem>
    </DescriptionList>
  );
}

const NO_RANK = "__none__";

/**
 * Editable department + per-department rank assignments for a member. Adding a
 * department or setting a rank requires an active member (enforced by the API);
 * removals are allowed for any status.
 */
function MemberDepartmentsCard({ member }: { member: MemberDetail; }) {
  const { viewer } = useCommunityContext();
  // Assigning people is managing members, but the lists to pick from take reading departments.
  const canManage = viewer.canManageMembers && viewer.canReadDepartments;
  const departmentsQuery = useDepartments({ enabled: canManage });
  const ranksQuery = useRanks(undefined, { enabled: canManage });
  const isActive = member.status === "active";

  // Department ranks, ordered by position, keyed by department id.
  const ranksByDept = useMemo(() => {
    const map = new Map<string, Rank[]>();
    for (const rank of ranksQuery.data ?? []) {
      if (!rank.departmentId) continue;
      const list = map.get(rank.departmentId) ?? [];
      list.push(rank);
      map.set(rank.departmentId, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.position - b.position);
    return map;
  }, [ranksQuery.data]);

  const assignedDepartmentIds = useMemo(
    () => new Set(member.departments.map((d) => d.department.id)),
    [member.departments]
  );

  const unassignedDepartments = useMemo(
    () => (departmentsQuery.data ?? []).filter((d) => !assignedDepartmentIds.has(d.id)),
    [departmentsQuery.data, assignedDepartmentIds]
  );

  // The member's place in the community-wide staff ladder.
  const isCommunityOwner = member.ranks.some((r) => r.rank.systemKey === "owner");
  const communityRank = communityRankOf(member);
  const assignableCommunityRanks = (ranksQuery.data ?? []).filter(
    (rank) => rank.departmentId === null && !rank.systemKey
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Departments &amp; ranks</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap="md">
          {ranksQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't load ranks</AlertTitle>
              <AlertDescription>{errorMessage(ranksQuery.error)}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-label">Community rank</span>
            <MemberCommunityRankControl
              membershipId={member.id}
              isOwner={isCommunityOwner}
              currentRank={communityRank}
              assignable={assignableCommunityRanks}
              canManage={canManage && isActive}
            />
          </div>

          {member.departments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not assigned to any department.</p>
          ) : (
            <Stack gap="sm">
              {member.departments.map((entry) => {
                const currentRank = member.ranks.find(
                  (r) => r.rank.departmentId === entry.department.id
                )?.rank;
                return (
                  <MemberDepartmentRow
                    key={entry.department.id}
                    membershipId={member.id}
                    departmentId={entry.department.id}
                    departmentSlug={entry.department.slug}
                    departmentIconUrl={entry.department.iconUrl}
                    departmentName={entry.department.name}
                    currentRankId={currentRank?.id ?? null}
                    currentRankName={currentRank?.name ?? null}
                    rankOptions={ranksByDept.get(entry.department.id) ?? []}
                    ranksLoading={ranksQuery.isPending}
                    canManage={canManage}
                    isActive={isActive}
                  />
                );
              })}
            </Stack>
          )}

          {departmentsQuery.isError ? (
            <p className="text-sm text-destructive">
              Couldn't load the departments. {errorMessage(departmentsQuery.error)}
            </p>
          ) : canManage && isActive ? (
            <AssignDepartmentControl
              membershipId={member.id}
              departments={unassignedDepartments}
              loading={departmentsQuery.isPending}
            />
          ) : canManage ? (
            <p className="text-xs text-muted-foreground">
              Department and rank assignment is available for active members.
            </p>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

const COMMUNITY_RANK_NONE = "__everyone__";

/** Sets a member's community-wide rank (their place in the staff ladder). */
function MemberCommunityRankControl({
  membershipId,
  isOwner,
  currentRank,
  assignable,
  canManage
}: {
  membershipId: string;
  isOwner: boolean;
  currentRank: { id: string; name: string } | null;
  assignable: Rank[];
  canManage: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (rankId: string | null) =>
      rankId
        ? api.promoteRankMember(rankId, membershipId)
        : currentRank
          ? api.demoteRankMember(currentRank.id, membershipId)
          : Promise.resolve(),
    onSuccess: () => {
      invalidateCommunity(queryClient);
      toast({ title: "Community rank updated", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  if (isOwner) {
    return <Badge variant="success">Owner</Badge>;
  }
  if (!canManage) {
    return <Badge variant="outline">{currentRank?.name ?? "Everyone"}</Badge>;
  }

  return (
    <Select
      value={currentRank?.id ?? COMMUNITY_RANK_NONE}
      onValueChange={(value) => mutation.mutate(value === COMMUNITY_RANK_NONE ? null : value)}
      disabled={mutation.isPending}
    >
      <SelectTrigger className="h-8 w-52" aria-label="Community rank">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={COMMUNITY_RANK_NONE}>Everyone</SelectItem>
        {assignable.map((rank) => (
          <SelectItem key={rank.id} value={rank.id}>
            {rank.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function MemberDepartmentRow({
  membershipId,
  departmentId,
  departmentSlug,
  departmentIconUrl,
  departmentName,
  currentRankId,
  currentRankName,
  rankOptions,
  ranksLoading,
  canManage,
  isActive
}: {
  membershipId: string;
  departmentId: string;
  departmentSlug: string;
  departmentIconUrl: string | null;
  departmentName: string;
  currentRankId: string | null;
  currentRankName: string | null;
  rankOptions: Rank[];
  ranksLoading: boolean;
  canManage: boolean;
  isActive: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const removeDepartment = useRemoveMemberDepartment(membershipId);
  const setRank = useSetMemberRank(membershipId);
  const clearRank = useClearMemberRank(membershipId);
  const rankBusy = setRank.isPending || clearRank.isPending;

  // Assigning a rank requires an active member (API-enforced). For non-active
  // members, only allow clearing the rank they already hold — never offer ranks
  // that the backend would reject.
  const selectableRanks = isActive
    ? rankOptions
    : rankOptions.filter((rank) => rank.id === currentRankId);

  function handleRankChange(value: string) {
    if (value === (currentRankId ?? NO_RANK)) return;
    if (value === NO_RANK) {
      if (!currentRankId) return;
      clearRank.mutate(currentRankId, {
        onSuccess: () => toast({ title: "Rank removed", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      });
      return;
    }
    setRank.mutate(value, {
      onSuccess: () => toast({ title: "Rank updated", variant: "success" }),
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleRemove() {
    await removeDepartment.mutateAsync(departmentId);
    toast({ title: `Removed from ${departmentName}`, variant: "success" });
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      <span className="flex min-w-0 items-center gap-3">
        <EntityIcon src={departmentIconUrl} alt={departmentName} className="size-7" />
        <Link
          to={`/departments/${departmentSlug}`}
          className="text-sm font-medium text-foreground hover:underline"
        >
          {departmentName}
        </Link>
      </span>
      <div className="flex items-center gap-2">
        <MemberDepartmentRankControl
          ranksLoading={ranksLoading}
          canManage={canManage}
          selectableRanks={selectableRanks}
          currentRankId={currentRankId}
          currentRankName={currentRankName}
          departmentName={departmentName}
          rankBusy={rankBusy}
          onRankChange={handleRankChange}
        />
        {canManage ? (
          <IconButton
            label={`Remove from ${departmentName}`}
            size="sm"
            variant="ghost"
            loading={removeDepartment.isPending}
            onClick={() =>
              confirm({
                title: `Remove from ${departmentName}?`,
                description: `This unassigns the member from ${departmentName} and drops any rank they hold there. They stay a member of the community.`,
                confirmLabel: "Remove from department",
                destructive: true,
                onConfirm: handleRemove
              })
            }
          >
            <Trash2 />
          </IconButton>
        ) : null}
      </div>
      {dialog}
    </div>
  );
}

function MemberDepartmentRankControl({
  ranksLoading,
  canManage,
  selectableRanks,
  currentRankId,
  currentRankName,
  departmentName,
  rankBusy,
  onRankChange
}: {
  ranksLoading: boolean;
  canManage: boolean;
  selectableRanks: Rank[];
  currentRankId: string | null;
  currentRankName: string | null;
  departmentName: string;
  rankBusy: boolean;
  onRankChange: (value: string) => void;
}) {
  if (!canManage) {
    return <Badge variant="outline">{currentRankName ?? "No rank"}</Badge>;
  }
  if (ranksLoading) {
    return <span className="text-xs text-muted-foreground">Loading ranks…</span>;
  }
  // Nothing to assign and nothing assigned: show a static hint rather than an empty select.
  if (selectableRanks.length === 0 && !currentRankId) {
    return <span className="text-xs text-muted-foreground">No ranks</span>;
  }
  return (
    <Select value={currentRankId ?? NO_RANK} onValueChange={onRankChange} disabled={rankBusy}>
      <SelectTrigger className="h-8 w-44" aria-label={`Rank in ${departmentName}`}>
        <SelectValue placeholder="No rank" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_RANK}>No rank</SelectItem>
        {selectableRanks.map((rank) => (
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

function AssignDepartmentControl({
  membershipId,
  departments,
  loading
}: {
  membershipId: string;
  departments: Department[];
  loading: boolean;
}) {
  const { toast } = useToast();
  const assign = useAssignMemberDepartment(membershipId);
  const [selected, setSelected] = useState("");

  const options = useMemo(
    () => departments.map((d) => ({ value: d.id, label: d.name, iconUrl: d.iconUrl })),
    [departments]
  );

  function handleAssign() {
    if (!selected) return;
    assign.mutate(selected, {
      onSuccess: () => {
        toast({ title: "Department assigned", variant: "success" });
        setSelected("");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Combobox
        className="w-full sm:w-72"
        options={options}
        value={selected}
        onChange={setSelected}
        placeholder={loading ? "Loading departments…" : "Add to a department"}
        searchPlaceholder="Search departments"
        emptyText="No more departments"
        disabled={loading}
        aria-label="Select a department to assign"
      />
      <Button onClick={handleAssign} loading={assign.isPending} disabled={!selected}>
        Assign department
      </Button>
    </div>
  );
}

function NotesCard({
  member,
  canManage
}: {
  member: MemberDetail;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const mutation = useUpdateMemberNotes(member.id);
  const { draft, edit, dirty } = useDraft({ notes: member.notes ?? "" });
  useUnsavedChanges(dirty);

  function handleSave() {
    const notes = draft.notes.trim();
    edit({ notes });
    mutation.mutate(
      { notes: notes || null },
      { onSuccess: () => toast({ title: "Notes saved", variant: "success" }) }
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notes</CardTitle>
      </CardHeader>
      <CardContent>
        {canManage ? (
          <Stack gap="md">
            {mutation.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save notes</AlertTitle>
                <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
              </Alert>
            ) : null}
            <Field>
              <FieldControl>
                <Textarea
                  value={draft.notes}
                  onChange={(event) => edit({ notes: event.target.value })}
                  aria-label="Notes"
                  rows={5}
                  maxLength={5000}
                  placeholder="Completed FTO phase 2 on 14 Mar. Cleared for solo patrol."
                />
              </FieldControl>
            </Field>
            <div className="flex justify-end">
              <Button onClick={handleSave} loading={mutation.isPending} disabled={!dirty}>
                Save notes
              </Button>
            </div>
          </Stack>
        ) : member.notes ? (
          <p className="whitespace-pre-wrap text-sm text-muted-foreground">{member.notes}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No notes.</p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Qualifications, discipline, and the applications a member came through are all
 * stored on the membership and were rendered nowhere — the profile showed a
 * roster row and a notes box for data the platform had all along.
 */
function MemberCertificationsCard({ member }: { member: MemberDetail }) {
  const certifications = readCertifications(member.certifications);
  if (certifications.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Certifications</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap="sm">
          {certifications.map((certification) => (
            <div
              key={`${certification.name}-${certification.issuedAt ?? ""}`}
              className="flex flex-wrap items-center justify-between gap-3 border border-border px-3 py-2"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                <Award aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                {certification.name}
              </span>
              <span className="text-xs text-muted-foreground">
                {formatDate(certification.issuedAt)}
                {certification.issuedBy ? ` · by ${certification.issuedBy}` : ""}
              </span>
            </div>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

function MemberInfractionsCard({ member }: { member: MemberDetail }) {
  const infractions = readInfractions(member.infractions);
  if (infractions.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Infractions</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap="sm">
          {infractions.map((infraction, index) => (
            <div
              key={`${infraction.type}-${infraction.at ?? index}`}
              className="flex flex-wrap items-start justify-between gap-3 border border-border px-3 py-2"
            >
              <span className="flex min-w-0 items-start gap-2 text-sm">
                <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">{humanize(infraction.type)}</span>
                  {infraction.reason ? (
                    <span className="block text-xs text-muted-foreground">{infraction.reason}</span>
                  ) : null}
                </span>
              </span>
              <span className="text-xs text-muted-foreground">{formatDate(infraction.at)}</span>
            </div>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

function MemberApplicationsCard({
  member
}: {
  member: MemberDetail;
}) {
  const { viewer } = useCommunityContext();
  const history = readApplicationHistory(member.applicationHistory);
  if (history.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Applications</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap="sm">
          {history.map((entry) => {
            const label = (
              <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                <ScrollText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                {entry.formTitle}
              </span>
            );
            return (
              <div
                key={entry.responseId}
                className="flex flex-wrap items-center justify-between gap-3 border border-border px-3 py-2"
              >
                {viewer.canReadApplications ? (
                  <Link
                    to={`/applications/${entry.formId}/responses/${entry.responseId}`}
                    className="min-w-0 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {label}
                  </Link>
                ) : (
                  label
                )}
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={entry.decision === "accepted" ? "success" : "neutral"}>
                    {humanize(entry.decision)}
                  </Badge>
                  {formatDate(entry.decidedAt)}
                </span>
              </div>
            );
          })}
        </Stack>
      </CardContent>
    </Card>
  );
}

function MemberHistoryCard({ membershipId }: { membershipId: string }) {
  const query = useMemberHistory(membershipId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>History</CardTitle>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <LoadingState label="Loading history…" />
        ) : query.isError ? (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        ) : query.data.length === 0 ? (
          <EmptyState icon={<History aria-hidden />} title="No history yet" description="Staff actions on this member will appear here." />
        ) : (
          <Timeline>
            {query.data.map((entry, index) => (
              <TimelineItem
                key={entry.id}
                last={index === query.data.length - 1}
                title={memberActionLabel[entry.action] ?? entry.action}
                time={formatDateTime(entry.createdAt)}
              >
                <Stack gap="xs">
                  <span>
                    {entry.actor ? `by ${entry.actor.displayName}` : "by system"}
                  </span>
                  {entry.reason ? <span className="italic">“{entry.reason}”</span> : null}
                </Stack>
              </TimelineItem>
            ))}
          </Timeline>
        )}
      </CardContent>
    </Card>
  );
}
