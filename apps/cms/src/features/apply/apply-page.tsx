import { Link, Navigate, useLocation } from "react-router-dom";
import type { ApplicationResponseStatus } from "@open8/types";
import { errorMessage } from "@open8/api-client";
import { useSession } from "@open8/app-shell";
import {
  Button,
  Card,
  DepartmentPlate,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Stack,
  useToast
} from "@open8/ui";

import type { ApplyFormSummary, MyApplication } from "../../lib/api";
import { useApplyForms, useMyApplications, useWithdrawApplication } from "../../lib/applications";
import { usePublicCommunity } from "../../lib/communities";
import { linkDiscord, useDiscordLinkResult } from "../../lib/discord-link";
import { formatDate } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { isResponseInFlight } from "../applications/application-meta";
import { DiscordButton } from "../communities/community-card";
import { JoinStep } from "../communities/community-public-landing";

/** Where an application stands, in the applicant's words. */
const standing: Record<ApplicationResponseStatus, string> = {
  submitted: "Waiting for staff",
  under_review: "Staff are reading it",
  interview: "Staff want to talk to you",
  accepted: "Accepted",
  denied: "Not accepted",
  withdrawn: "You took it back"
};

export function ApplyPage() {
  const site = usePublicCommunity();
  const forms = useApplyForms();
  const mine = useMyApplications();
  const sent = useLocation().state?.sent === true;
  useDiscordLinkResult();

  const failed = [site, forms, mine].find((query) => query.isError);
  if (failed) {
    return <ErrorState description={errorMessage(failed.error)} onRetry={() => failed.refetch()} />;
  }
  // What was cached before an application was sent would lead straight back to its form.
  if (!site.data || !forms.data || !mine.data || (mine.data.length === 0 && (mine.isFetching || forms.isFetching))) {
    return <LoadingState label="Loading…" />;
  }
  if (site.data.community === null) return <Navigate to="/" replace />;

  const { community, viewer, discordConnected } = site.data;
  // Home explains what happened and who to ask.
  if (viewer.membershipStatus === "suspended" || viewer.membershipStatus === "banned") {
    return <Navigate to="/" replace />;
  }

  const open = forms.data.forms;
  const canJoin = community.accessMode === "public" && viewer.membershipStatus === null;
  if (open.length === 1 && mine.data.length === 0) {
    return <Navigate to={`/apply/${open[0].slug}`} replace />;
  }

  const waiting = mine.data.find(({ status }) => isResponseInFlight(status));
  const announce = waiting && (sent || !viewer.isMember);

  return (
    <Stack gap="xl" className="mx-auto max-w-2xl">
      {announce ? (
        <Stack gap="md">
          <div>
            <h1 className="text-2xl font-bold leading-[30px]">
              {waiting.status === "interview" ? "Staff want to talk to you" : "Your application is in"}
            </h1>
            <p className="mt-1">
              {waiting.status === "interview"
                ? "They'll decide after that. You'll see their answer on this page."
                : `The staff of ${community.name} read it and decide. You'll see their answer on this page.`}
            </p>
          </div>
          {discordConnected ? <DiscordOffer inviteUrl={community.discordInviteUrl} /> : null}
        </Stack>
      ) : (
        <PageHeader
          title={viewer.isMember ? "Apply to a department" : canJoin ? community.name : `Apply to ${community.name}`}
        />
      )}

      {canJoin ? (
        <Card className="px-5 pb-5">
          <JoinStep name={community.name} />
        </Card>
      ) : open.length > 0 ? (
        <Stack gap="sm">
          {announce ? <h2 className="text-[17px] font-semibold leading-6">You can also apply for</h2> : null}
          <OpenForms forms={open} />
        </Stack>
      ) : waiting ? null : (
        <EmptyState
          title={
            viewer.isMember
              ? "No department is taking applications right now"
              : `${community.name} isn't taking applications right now`
          }
          description={
            community.discordInviteUrl ? "Ask staff on Discord when they open again." : "Come back later."
          }
          action={<DiscordButton url={community.discordInviteUrl} />}
        />
      )}

      {mine.data.length > 0 ? <MyApplications applications={mine.data} /> : null}
    </Stack>
  );
}

function OpenForms({ forms }: { forms: ApplyFormSummary[] }) {
  return (
    <Card>
      <ul className="divide-y divide-border">
        {forms.map((form) => (
          <li key={form.id} className="flex items-center justify-between gap-4 px-5 py-4">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
                {form.title}
                {form.targetDepartment ? <DepartmentPlate department={form.targetDepartment} /> : null}
              </p>
              {form.description ? (
                <p className="mt-0.5 text-sm text-muted-foreground">{form.description}</p>
              ) : null}
            </div>
            <Button asChild variant="secondary" className="shrink-0">
              <Link to={`/apply/${form.slug}`} aria-label={`Apply: ${form.title}`}>
                Apply
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The bot can only write to people who are on the server too. */
function DiscordOffer({ inviteUrl }: { inviteUrl: string | null }) {
  const { data: session } = useSession();
  if (!session || session.account.discordUsername) return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="font-sans text-base font-semibold">Hear it on Discord</h2>
        <p className="text-sm text-muted-foreground">
          Link your account and we'll message you when staff answer. You have to be in the{" "}
          {inviteUrl ? (
            <a
              href={inviteUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm text-info underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Discord server
            </a>
          ) : (
            "Discord server"
          )}
          .
        </p>
      </div>
      <Button onClick={linkDiscord}>Link Discord</Button>
    </Card>
  );
}

function MyApplications({ applications }: { applications: MyApplication[] }) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const withdraw = useWithdrawApplication();

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleWithdraw(id: string) {
    await withdraw.mutateAsync(id);
    toast({ title: "Application withdrawn", variant: "success" });
  }

  return (
    <Stack gap="sm">
      <h2 className="text-[17px] font-semibold leading-6">Your applications</h2>
      <Card>
        <ul className="divide-y divide-border">
          {applications.map(({ id, form, status, submittedAt, message }) => (
            <li key={id} className="px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{form.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {standing[status]}. Sent {formatDate(submittedAt)}.
                  </p>
                </div>
                {isResponseInFlight(status) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-mx-3"
                    aria-label={`Withdraw: ${form.title}`}
                    onClick={() =>
                      confirm({
                        title: "Withdraw your application?",
                        description:
                          "Staff won't decide on it any more. You can apply again while the form is open.",
                        confirmLabel: "Withdraw",
                        destructive: true,
                        onConfirm: () => handleWithdraw(id)
                      })
                    }
                  >
                    Withdraw
                  </Button>
                ) : null}
              </div>
              {message ? (
                <div className="mt-3 rounded bg-secondary px-4 py-3">
                  <p className="text-[13px] text-muted-foreground">Staff wrote</p>
                  <p className="whitespace-pre-wrap break-words">{message}</p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
      {dialog}
    </Stack>
  );
}
