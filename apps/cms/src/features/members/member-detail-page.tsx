import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  Combobox,
  DepartmentCrest,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  IconButton,
  LoadingState,
  PageHeader,
  SaveBar,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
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
import { BackLink } from "../../components/back-link";
import { invalidateCommunity } from "../../lib/query-keys";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { RankSelect } from "../ranks/rank-select";
import { MemberDiscordCard } from "./member-discord-card";
import { MemberActionsMenu } from "./member-actions";
import { MemberAvatar } from "./member-avatar";
import {
  humanize,
  readApplicationHistory,
  readCertifications,
  readInfractions
} from "./member-json";
import { memberActionLabel } from "./member-status";
import { MemberStatusIndicator } from "./member-status-indicator";

export function MemberDetailPage() {
  const { membershipId } = useParams<{ membershipId: string }>();
  const query = useMember(membershipId as string);
  usePageTitle(query.data && (query.data.displayName ?? query.data.account.displayName));

  if (query.isPending) {
    return <LoadingState label="Loading member…" />;
  }
  if (query.isError) {
    return isForbidden(query.error) ? (
      <Forbidden
        requiredPermission="cms.members.read"
        description="You don't have permission to see this member."
      />
    ) : (
      <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
    );
  }
  return <MemberDetailContent member={query.data} />;
}

function MemberDetailContent({ member }: { member: MemberDetail }) {
  const { community, viewer } = useCommunityContext();
  const canManage = viewer.canManageMembers;
  const isOwner = member.accountId === community.ownerAccountId;
  const name = member.displayName ?? member.account.displayName;
  const robloxId = member.robloxUserId ?? member.account.robloxUserId;
  // Nobody but the owner gets to read, or write, the staff notes about themselves.
  const showNotes =
    member.notes !== undefined && (viewer.isOwner || member.accountId !== viewer.accountId);

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/members">Members</BackLink>}
        icon={<MemberAvatar account={member.account} name={name} size="xl" />}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {name}
            {isOwner ? <Badge className="font-sans">Owner</Badge> : null}
            <span className="font-sans">
              <MemberStatusIndicator status={member.status} />
            </span>
          </span>
        }
        description={[
          member.robloxUsername ?? member.account.robloxUsername,
          robloxId && `Roblox ID ${robloxId}`,
          member.joinedAt && `Joined ${formatDate(member.joinedAt)}`
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {viewer.canReadAudit ? (
              <Button asChild variant="ghost">
                <Link to={`/settings/activity?objectId=${member.id}`}>View in audit log</Link>
              </Button>
            ) : null}
            {canManage && !isOwner ? (
              <MemberActionsMenu membershipId={member.id} status={member.status} memberName={name} />
            ) : null}
          </>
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
            <MemberRanksCard member={member} />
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
 * Where someone serves and at what rank. Adding a department or setting a rank
 * requires an active member (enforced by the API); removals are allowed for any status.
 */
function MemberRanksCard({ member }: { member: MemberDetail }) {
  const { viewer } = useCommunityContext();
  // Assigning people is managing members, but the lists to pick from take reading departments.
  const canManage = viewer.canManageMembers && viewer.canReadDepartments;
  const departments = useDepartments({ enabled: canManage });
  const ranks = useRanks(undefined, { enabled: canManage });
  const isActive = member.status === "active";

  // Highest rank first, as the API orders them.
  const ranksOf = (departmentId: string | null) =>
    (ranks.data ?? []).filter((rank) => rank.departmentId === departmentId && !rank.systemKey);
  const rankIn = (departmentId: string | null) =>
    member.ranks.find(({ rank }) => rank.departmentId === departmentId && !rank.systemKey)?.rank ?? null;

  const unassigned = (departments.data ?? []).filter(
    (department) => !member.departments.some((entry) => entry.department.id === department.id)
  );
  const loadError = ranks.error ?? departments.error;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Departments and ranks</CardTitle>
        {loadError ? (
          <p className="text-sm text-destructive">
            Couldn't load what's needed to change these. {errorMessage(loadError)}
          </p>
        ) : null}
      </CardHeader>
      <ul className="divide-y divide-border">
        {member.departments.map(({ assignment, department }) => (
          <MemberDepartmentRow
            key={department.id}
            membershipId={member.id}
            department={department}
            callsign={assignment.callsign}
            currentRank={rankIn(department.id)}
            // Someone who isn't active can only lose the rank they have.
            ranks={isActive ? ranksOf(department.id) : []}
            canManage={canManage && ranks.isSuccess}
          />
        ))}
        {member.departments.length === 0 ? (
          <li className="px-5 py-3 text-sm text-muted-foreground">Not in a department.</li>
        ) : null}
        <CommunityRankRow
          member={member}
          currentRank={rankIn(null)}
          ranks={ranksOf(null)}
          canManage={canManage && isActive && ranks.isSuccess}
        />
      </ul>
      {canManage && isActive && departments.isSuccess && unassigned.length > 0 ? (
        <AssignDepartmentControl membershipId={member.id} departments={unassigned} />
      ) : null}
      {canManage && !isActive ? (
        <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">
          Only active members can be given departments and ranks.
        </p>
      ) : null}
    </Card>
  );
}

const rankRowClass =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 px-5 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_14rem_7rem_2rem]";

type HeldRank = MemberDetail["ranks"][number]["rank"];

/** Someone's place among the ranks that apply everywhere. */
function CommunityRankRow({
  member,
  currentRank,
  ranks,
  canManage
}: {
  member: MemberDetail;
  currentRank: HeldRank | null;
  ranks: Rank[];
  canManage: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (rankId: string | null) =>
      rankId
        ? api.promoteRankMember(rankId, member.id)
        : currentRank
          ? api.demoteRankMember(currentRank.id, member.id)
          : Promise.resolve(),
    onSuccess: () => {
      invalidateCommunity(queryClient);
      toast({ title: "Community rank changed", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  const isOwner = member.ranks.some(({ rank }) => rank.systemKey === "owner");

  return (
    <li className={rankRowClass}>
      <span className="font-semibold">Community rank</span>
      <div className="col-start-1 min-w-0 sm:col-start-auto">
        {isOwner ? (
          "Owner"
        ) : (
          <RankSelect
            ranks={ranks}
            current={currentRank}
            empty="No community rank"
            onChange={(rankId) => mutation.mutate(rankId)}
            label="Community rank"
            disabled={mutation.isPending}
            readOnly={!canManage}
          />
        )}
      </div>
    </li>
  );
}

function MemberDepartmentRow({
  membershipId,
  department,
  callsign,
  currentRank,
  ranks,
  canManage
}: {
  membershipId: string;
  department: MemberDetail["departments"][number]["department"];
  callsign: string | null;
  currentRank: HeldRank | null;
  ranks: Rank[];
  canManage: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const removeDepartment = useRemoveMemberDepartment(membershipId);
  const setRank = useSetMemberRank(membershipId);
  const clearRank = useClearMemberRank(membershipId);

  function handleRankChange(rankId: string | null) {
    const callbacks = {
      onSuccess: () => toast({ title: `${department.name} rank changed`, variant: "success" as const }),
      onError: (error: Error) => toast({ title: errorMessage(error), variant: "destructive" as const })
    };
    if (rankId) setRank.mutate(rankId, callbacks);
    else if (currentRank) clearRank.mutate(currentRank.id, callbacks);
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleRemove() {
    await removeDepartment.mutateAsync(department.id);
    toast({ title: `Removed from ${department.name}`, variant: "success" });
  }

  return (
    <li className={rankRowClass}>
      <Link
        to={`/departments/${department.slug}`}
        className="group flex min-w-0 items-center gap-3 rounded-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <DepartmentCrest department={department} />
        <span className="truncate group-hover:underline">{department.name}</span>
      </Link>
      <div className="col-start-1 min-w-0 sm:col-start-auto">
        <RankSelect
          ranks={ranks.length > 0 || !currentRank ? ranks : [currentRank]}
          current={currentRank}
          onChange={handleRankChange}
          label={`Rank in ${department.name}`}
          disabled={setRank.isPending || clearRank.isPending}
          readOnly={!canManage}
        />
      </div>
      <span className="text-callsign col-start-1 sm:col-start-auto">{callsign}</span>
      {canManage ? (
        <IconButton
          className="col-start-2 row-start-1 text-muted-foreground sm:col-start-auto sm:row-start-auto"
          label={`Remove from ${department.name}`}
          size="sm"
          variant="ghost"
          loading={removeDepartment.isPending}
          onClick={() =>
            confirm({
              title: `Remove from ${department.name}?`,
              description: "They lose their rank and callsign there. They stay a member of the community.",
              confirmLabel: "Remove from department",
              destructive: true,
              onConfirm: handleRemove
            })
          }
        >
          <Trash2 />
        </IconButton>
      ) : null}
      {dialog}
    </li>
  );
}

function AssignDepartmentControl({
  membershipId,
  departments
}: {
  membershipId: string;
  departments: Department[];
}) {
  const { toast } = useToast();
  const assign = useAssignMemberDepartment(membershipId);
  const [selected, setSelected] = useState("");

  function handleAssign() {
    if (!selected) return;
    assign.mutate(selected, {
      onSuccess: () => {
        toast({ title: "Added to department", variant: "success" });
        setSelected("");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
      <Combobox
        className="w-full sm:w-72"
        options={departments.map((department) => ({
          value: department.id,
          label: department.name,
          icon: <DepartmentCrest department={department} size="sm" />
        }))}
        value={selected}
        onChange={setSelected}
        placeholder="Choose a department"
        searchPlaceholder="Search departments"
        emptyText="No departments"
        aria-label="Department to add them to"
      />
      <Button variant="secondary" onClick={handleAssign} loading={assign.isPending} disabled={!selected}>
        Add to department
      </Button>
    </div>
  );
}

function NotesCard({ member, canManage }: { member: MemberDetail; canManage: boolean }) {
  const { toast } = useToast();
  const mutation = useUpdateMemberNotes(member.id);
  const { draft, edit, discard, dirty } = useDraft({ notes: member.notes ?? "" });
  useUnsavedChanges(dirty);

  function handleSave() {
    const notes = draft.notes.trim();
    edit({ notes });
    mutation.mutate(
      { notes: notes || null },
      { onSuccess: () => toast({ title: "Notes saved", variant: "success" }) }
    );
  }

  if (!canManage) {
    return (
      <Card className="max-w-2xl p-5">
        {member.notes ? (
          <p className="whitespace-pre-wrap text-base">{member.notes}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No notes.</p>
        )}
      </Card>
    );
  }

  return (
    <Stack gap="md" className="max-w-2xl">
      {mutation.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't save the notes</AlertTitle>
          <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Card className="p-5">
        <Field>
          <FieldLabel>Notes</FieldLabel>
          <FieldControl>
            <Textarea
              value={draft.notes}
              onChange={(event) => edit({ notes: event.target.value })}
              rows={8}
              maxLength={5000}
              placeholder="Completed FTO phase 2 on 14 Mar. Cleared for solo patrol."
            />
          </FieldControl>
          <FieldDescription>Only staff can read these.</FieldDescription>
        </Field>
      </Card>
      <SaveBar dirty={dirty} saving={mutation.isPending} onDiscard={discard} onSave={handleSave} />
    </Stack>
  );
}

/** A titled card of rows: what happened on the left, when on the right. */
function RecordCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-border text-sm">{children}</ul>
    </Card>
  );
}

function RecordRow({ aside, children }: { aside: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3">
      <div className="min-w-0">{children}</div>
      <span className="text-muted-foreground">{aside}</span>
    </li>
  );
}

function MemberCertificationsCard({ member }: { member: MemberDetail }) {
  const certifications = readCertifications(member.certifications);
  if (certifications.length === 0) return null;

  return (
    <RecordCard title="Certifications">
      {certifications.map((certification) => (
        <RecordRow
          key={`${certification.name}-${certification.issuedAt ?? ""}`}
          aside={[
            certification.issuedBy && `By ${certification.issuedBy}`,
            certification.issuedAt && formatDate(certification.issuedAt)
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <span className="font-semibold">{certification.name}</span>
        </RecordRow>
      ))}
    </RecordCard>
  );
}

function MemberInfractionsCard({ member }: { member: MemberDetail }) {
  const infractions = readInfractions(member.infractions);
  if (infractions.length === 0) return null;

  return (
    <RecordCard title="Infractions">
      {infractions.map((infraction, index) => (
        <RecordRow
          key={`${infraction.type}-${infraction.at ?? index}`}
          aside={infraction.at ? formatDate(infraction.at) : null}
        >
          <span className="block font-semibold">{humanize(infraction.type)}</span>
          {infraction.reason ? <span className="block text-muted-foreground">{infraction.reason}</span> : null}
        </RecordRow>
      ))}
    </RecordCard>
  );
}

function MemberApplicationsCard({ member }: { member: MemberDetail }) {
  const { viewer } = useCommunityContext();
  const history = readApplicationHistory(member.applicationHistory);
  if (history.length === 0) return null;

  return (
    <RecordCard title="Applications">
      {history.map((entry) => (
        <RecordRow
          key={entry.responseId}
          aside={[humanize(entry.decision), entry.decidedAt && formatDate(entry.decidedAt)]
            .filter(Boolean)
            .join(" · ")}
        >
          {viewer.canReadApplications ? (
            <Link
              to={`/applications/${entry.formId}/responses/${entry.responseId}`}
              className="rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {entry.formTitle}
            </Link>
          ) : (
            <span className="font-semibold">{entry.formTitle}</span>
          )}
        </RecordRow>
      ))}
    </RecordCard>
  );
}

function MemberHistoryCard({ membershipId }: { membershipId: string }) {
  const query = useMemberHistory(membershipId);

  if (query.isPending) {
    return <LoadingState label="Loading history…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  if (query.data.length === 0) {
    return <EmptyState title="Nothing has happened yet" />;
  }
  return (
    <Card>
      <ul className="divide-y divide-border text-sm">
        {query.data.map((entry) => (
          <RecordRow key={entry.id} aside={formatDateTime(entry.createdAt)}>
            <span>
              <span className="font-semibold">{memberActionLabel[entry.action] ?? humanize(entry.action)}</span>
              {entry.actor ? <span className="text-muted-foreground"> by {entry.actor.displayName}</span> : null}
            </span>
            {entry.reason ? <span className="block text-muted-foreground">{entry.reason}</span> : null}
          </RecordRow>
        ))}
      </ul>
    </Card>
  );
}
