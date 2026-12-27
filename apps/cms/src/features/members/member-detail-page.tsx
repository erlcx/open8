import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardTitle,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  LoadingState,
  PageHeader,
  PersonAvatar,
  SaveBar,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import { BackLink } from "../../components/back-link";
import type { MemberDetail } from "../../lib/api";
import { useApplicationResponses } from "../../lib/applications";
import { useCharacters } from "../../lib/characters";
import { formatDate } from "../../lib/format";
import { useMember, useUpdateMemberNotes } from "../../lib/members";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { responseStatusLabel } from "../applications/application-meta";
import { useCommunityContext } from "../communities/community-layout";
import { MemberActionsMenu } from "./member-actions";
import { MemberAvatar } from "./member-avatar";
import { MemberDepartmentsCard } from "./member-departments-card";
import { MemberDiscordCard } from "./member-discord-card";
import { MemberHistoryCard } from "./member-history";
import { humanize, readApplicationHistory, readCertifications, readInfractions } from "./member-json";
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
  return <MemberFile key={query.data.id} member={query.data} />;
}

/** Everything about one person, on one page. */
function MemberFile({ member }: { member: MemberDetail }) {
  const { community, viewer } = useCommunityContext();
  const isOwner = member.accountId === community.ownerAccountId;
  const isSelf = member.accountId === viewer.accountId;
  const name = member.displayName ?? member.account.displayName;
  // Nobody but the owner gets to read, or write, the staff notes about themselves.
  const showNotes = member.notes !== undefined && (viewer.isOwner || !isSelf);
  const notes = useNotes(member);

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={viewer.canReadMembers ? <BackLink to="/members">Members</BackLink> : undefined}
        icon={<MemberAvatar account={member.account} name={name} size="xl" />}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {name}
            <span className="font-sans">
              <MemberStatusIndicator status={member.status} />
            </span>
          </span>
        }
        description={<Facts member={member} />}
        actions={
          <>
            {viewer.canReadAudit ? (
              <Button asChild variant="ghost">
                <Link to={`/settings/activity?objectId=${member.id}`}>Activity</Link>
              </Button>
            ) : null}
            {viewer.canManageMembers && !isOwner ? (
              <MemberActionsMenu membershipId={member.id} status={member.status} memberName={name} />
            ) : null}
          </>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <MemberDepartmentsCard member={member} name={name} />
        <Stack gap="lg" className="lg:row-span-2">
          {showNotes ? (
            viewer.canManageMembers ? (
              <NotesCard notes={notes} />
            ) : member.notes ? (
              <Card className="p-5">
                <CardTitle>Staff notes</CardTitle>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm">{member.notes}</p>
              </Card>
            ) : null
          ) : null}
          <MemberDiscordCard member={member} />
        </Stack>
        <Stack gap="lg">
          {viewer.canReadRecords || isSelf ? <CharactersCard membershipId={member.id} /> : null}
          <ApplicationsCard member={member} />
          <CertificationsCard member={member} />
          <InfractionsCard member={member} />
          <MemberHistoryCard membershipId={member.id} accountId={member.accountId} />
        </Stack>
      </div>

      <SaveBar dirty={notes.dirty} saving={notes.saving} onDiscard={notes.discard} onSave={notes.save} />
    </Stack>
  );
}

function Facts({ member }: { member: MemberDetail }) {
  const robloxId = member.robloxUserId ?? member.account.robloxUserId;
  const robloxName = member.robloxUsername ?? member.account.robloxUsername;
  const { discordUsername } = member.account;
  return (
    <span className="flex flex-wrap gap-x-5">
      {robloxName ? (
        <span>
          Roblox{" "}
          {robloxId ? (
            <a
              href={`https://www.roblox.com/users/${robloxId}/profile`}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {robloxName}
            </a>
          ) : (
            <span className="text-foreground">{robloxName}</span>
          )}
        </span>
      ) : null}
      {discordUsername ? (
        <span>
          Discord <span className="text-foreground">{discordUsername}</span>
        </span>
      ) : null}
      {member.joinedAt ? <span>Joined {formatDate(member.joinedAt)}</span> : null}
    </span>
  );
}

function useNotes(member: MemberDetail) {
  const { toast } = useToast();
  const mutation = useUpdateMemberNotes(member.id);
  const { draft, edit, discard, dirty } = useDraft({ notes: member.notes ?? "" });
  useUnsavedChanges(dirty);

  return {
    value: draft.notes,
    set: (notes: string) => edit({ notes }),
    dirty,
    discard,
    saving: mutation.isPending,
    error: mutation.error,
    save() {
      const notes = draft.notes.trim();
      edit({ notes });
      mutation.mutate(
        { notes: notes || null },
        { onSuccess: () => toast({ title: "Notes saved", variant: "success" }) }
      );
    }
  };
}

function NotesCard({ notes }: { notes: ReturnType<typeof useNotes> }) {
  return (
    <Card className="grid gap-3 p-5">
      {notes.error ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't save the notes</AlertTitle>
          <AlertDescription>{errorMessage(notes.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Field>
        <FieldLabel className="text-[17px] font-semibold leading-6">Staff notes</FieldLabel>
        <FieldControl>
          <Textarea
            value={notes.value}
            onChange={(event) => notes.set(event.target.value)}
            rows={5}
            maxLength={5000}
            placeholder="Completed FTO phase 2 on 14 Mar. Cleared for solo patrol."
          />
        </FieldControl>
        <FieldDescription>Only staff can read these.</FieldDescription>
      </Field>
    </Card>
  );
}

/** A titled list: what on the left, when on the right. */
function ListCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardTitle className="px-5 pb-3 pt-5">{title}</CardTitle>
      <ul className="divide-y divide-border border-t border-border text-sm">{children}</ul>
    </Card>
  );
}

function ListRow({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-0.5 px-5 py-2.5">
      <div className="min-w-0 break-words">{children}</div>
      {aside ? <span className="text-muted-foreground">{aside}</span> : null}
    </li>
  );
}

const rowLink =
  "rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

function CharactersCard({ membershipId }: { membershipId: string }) {
  const query = useCharacters({ membershipId });
  if (query.isError) {
    return (
      <ErrorState title="Couldn't load the characters" description={errorMessage(query.error)} onRetry={() => query.refetch()} />
    );
  }
  if (!query.data?.characters.length) return null;
  return (
    <ListCard title="Characters">
      {query.data.characters.map((character) => (
        <ListRow key={character.id}>
          <Link to={`/characters/${character.id}`} className={`flex items-center gap-3 ${rowLink}`}>
            <PersonAvatar name={character.displayName} src={character.idPhotoUrl} />
            {character.displayName}
          </Link>
        </ListRow>
      ))}
    </ListCard>
  );
}

/** Their applications the viewer may open, or only how they went for staff who can't. */
function ApplicationsCard({ member }: { member: MemberDetail }) {
  const { viewer } = useCommunityContext();
  const query = useApplicationResponses(
    { applicantId: member.accountId },
    { enabled: viewer.canReadApplications }
  );
  if (query.isError) {
    return (
      <ErrorState
        title="Couldn't load the applications"
        description={errorMessage(query.error)}
        onRetry={() => query.refetch()}
      />
    );
  }
  const rows = viewer.canReadApplications
    ? (query.data ?? []).map((response) => ({
        id: response.id,
        title: response.form.title,
        path: `/applications/${response.form.id}/responses/${response.id}`,
        outcome: responseStatusLabel[response.status],
        at: response.decidedAt ?? response.submittedAt
      }))
    : readApplicationHistory(member.applicationHistory).map((entry) => ({
        id: entry.responseId,
        title: entry.formTitle,
        path: null,
        outcome: humanize(entry.decision),
        at: entry.decidedAt
      }));
  if (rows.length === 0) return null;

  return (
    <ListCard title="Applications">
      {rows.map(({ id, title, path, outcome, at }) => (
        <ListRow key={id} aside={at ? `${outcome} ${formatDate(at)}` : outcome}>
          {path ? (
            <Link to={path} className={rowLink}>
              {title}
            </Link>
          ) : (
            <span className="font-semibold">{title}</span>
          )}
        </ListRow>
      ))}
    </ListCard>
  );
}

function CertificationsCard({ member }: { member: MemberDetail }) {
  const certifications = readCertifications(member.certifications);
  if (certifications.length === 0) return null;
  return (
    <ListCard title="Certifications">
      {certifications.map((certification) => (
        <ListRow
          key={`${certification.name}-${certification.issuedAt ?? ""}`}
          aside={certification.issuedAt ? formatDate(certification.issuedAt) : null}
        >
          <span className="font-semibold">{certification.name}</span>
          {certification.issuedBy ? (
            <span className="text-muted-foreground"> from {certification.issuedBy}</span>
          ) : null}
        </ListRow>
      ))}
    </ListCard>
  );
}

function InfractionsCard({ member }: { member: MemberDetail }) {
  const infractions = readInfractions(member.infractions);
  if (infractions.length === 0) return null;
  return (
    <ListCard title="Infractions">
      {infractions.map((infraction, index) => (
        <ListRow
          key={`${infraction.type}-${infraction.at ?? index}`}
          aside={infraction.at ? formatDate(infraction.at) : null}
        >
          <span className="block font-semibold">{humanize(infraction.type)}</span>
          {infraction.reason ? <span className="block text-muted-foreground">{infraction.reason}</span> : null}
        </ListRow>
      ))}
    </ListCard>
  );
}
