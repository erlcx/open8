import type { ReactNode } from "react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  DepartmentPlate,
  EmptyState,
  ErrorState,
  LoadingState,
  Stack,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { JoinLink, PendingMember } from "../../lib/api";
import { formatDate } from "../../lib/format";
import {
  joinUrl,
  useCancelPendingMember,
  useJoinLinks,
  usePendingMembers,
  useRevokeJoinLink
} from "../../lib/joining";
import { useConfirm } from "../../lib/use-confirm";

/** Join links and the people who haven't signed in yet. Says nothing about either while it's empty. */
export function InvitedLists() {
  const links = useJoinLinks();
  const pending = usePendingMembers();

  if (links.isPending || pending.isPending) return <LoadingState label="Loading invites…" />;
  if (links.isError || pending.isError) {
    return (
      <ErrorState
        description={errorMessage(links.error ?? pending.error)}
        onRetry={() => {
          void links.refetch();
          void pending.refetch();
        }}
      />
    );
  }
  return (
    <>
      {links.data.length > 0 ? (
        <InviteCard title="Join links">
          {links.data.map((link) => (
            <LinkRow key={link.id} link={link} />
          ))}
        </InviteCard>
      ) : null}
      {pending.data.length > 0 ? (
        <InviteCard title="Haven't signed in yet">
          {pending.data.map((person) => (
            <PendingRow key={person.id} person={person} />
          ))}
        </InviteCard>
      ) : null}
    </>
  );
}

/** The Invited list beside the members. */
export function InvitedView() {
  const links = useJoinLinks();
  const pending = usePendingMembers();
  if (links.data?.length === 0 && pending.data?.length === 0) {
    return (
      <EmptyState
        title="No open invites"
        description="People you add who haven't signed in yet, and your join links, are listed here."
      />
    );
  }
  return (
    <Stack gap="lg">
      <InvitedLists />
    </Stack>
  );
}

function InviteCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-border border-t border-border text-sm">{children}</ul>
    </Card>
  );
}

/** Where someone ends up: "Cadet LCPD", or no department. */
function Destination({ department, rank }: Pick<JoinLink, "department" | "rank">) {
  if (!department) return <span className="font-semibold">No department</span>;
  return (
    <span className="flex flex-wrap items-center gap-2 font-semibold">
      {rank ? rank.name : department.name}
      <DepartmentPlate department={department} />
    </span>
  );
}

/** Why a link doesn't let anyone in anymore, in the order somebody would check. */
function linkProblem(link: JoinLink) {
  if (link.works) return null;
  if (link.maxUses !== null && link.uses >= link.maxUses) return "It's been used as often as it can be.";
  if (link.expiresAt && new Date(link.expiresAt) <= new Date()) return `It ended on ${formatDate(link.expiresAt)}.`;
  return `${link.createdBy} made it and can't add people there anymore.`;
}

function LinkRow({ link }: { link: JoinLink }) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const revoke = useRevokeJoinLink();
  const problem = linkProblem(link);

  function copy() {
    navigator.clipboard.writeText(joinUrl(link.code)).then(
      () => toast({ title: "Link copied", variant: "success" }),
      () => toast({ title: "Couldn't copy the link", variant: "destructive" })
    );
  }

  return (
    <li className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <Destination department={link.department} rank={link.rank} />
        <p className="text-muted-foreground">
          {[
            link.maxUses === null ? `${link.uses} used` : `${link.uses} of ${link.maxUses} used`,
            link.expiresAt ? (problem ? null : `Ends ${formatDate(link.expiresAt)}`) : "Never ends",
            `Made by ${link.createdBy}`
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {problem ? <p className="text-warning">Doesn't work anymore. {problem}</p> : null}
      </div>
      <div className="flex gap-2">
        {link.works ? (
          <Button variant="secondary" size="sm" onClick={copy}>
            Copy link
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            confirm({
              title: "Turn off this link?",
              description: "Nobody can join with it anymore. People who already joined stay.",
              confirmLabel: "Turn off link",
              destructive: true,
              onConfirm: async () => {
                await revoke.mutateAsync(link.id);
                toast({ title: "Link turned off", variant: "success" });
              }
            })
          }
        >
          Turn off
        </Button>
      </div>
      {dialog}
    </li>
  );
}

function PendingRow({ person }: { person: PendingMember }) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const cancel = useCancelPendingMember();

  return (
    <li className="flex items-start gap-3 px-5 py-3 sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="break-all font-semibold">{person.robloxUsername}</span>
          {person.department ? (
            <span className="flex items-center gap-2">
              {person.rank?.name}
              <DepartmentPlate department={person.department} />
            </span>
          ) : null}
        </div>
        <p className="text-muted-foreground">
          Added by {person.invitedBy} on {formatDate(person.createdAt)}
        </p>
        {person.works ? null : (
          <p className="text-warning">
            Signing in won't add them. {person.invitedBy} can't add people there anymore, so cancel this and add them
            yourself.
          </p>
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Cancel the invite for ${person.robloxUsername}`}
        onClick={() =>
          confirm({
            title: `Cancel the invite for ${person.robloxUsername}?`,
            description: "They won't become a member when they sign in.",
            confirmLabel: "Cancel invite",
            destructive: true,
            onConfirm: async () => {
              await cancel.mutateAsync(person.id);
              toast({ title: `Canceled the invite for ${person.robloxUsername}`, variant: "success" });
            }
          })
        }
      >
        Cancel invite
      </Button>
      {dialog}
    </li>
  );
}
