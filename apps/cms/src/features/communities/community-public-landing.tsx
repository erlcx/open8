import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Container,
  EmptyState,
  ErrorState,
  Field,
  FieldDescription,
  FieldLabel,
  LoadingState,
  Stack,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { AppHeader } from "../../components/app-header";
import { CopyInput } from "../../components/copy-input";
import type { CommunityProfile, PublicViewer } from "../../lib/api";
import { useApplyForms } from "../../lib/applications";
import { useJoinCommunity, usePublicCommunity } from "../../lib/communities";
import { invalidateCommunity } from "../../lib/query-keys";
import { CommunityCard, DiscordButton, NextStep } from "./community-card";
import { CommunitySetupPage } from "./community-setup-page";

/**
 * What someone sees when they can't open the community: first-time setup for the owner of
 * a new site, otherwise who runs it and the way in.
 */
export function CommunityPublicLanding() {
  const query = usePublicCommunity();

  if (query.data?.community === null && query.data.canSetUp) {
    return <CommunitySetupPage />;
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <AppHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Container className="py-8">
          {query.isPending ? (
            <LoadingState label="Loading community…" />
          ) : query.isError ? (
            <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
          ) : query.data.community === null ? (
            <NotSetUp robloxUserId={query.data.robloxUserId} />
          ) : (
            <CommunityCard community={query.data.community}>
              <WayIn community={query.data.community} viewer={query.data.viewer} />
            </CommunityCard>
          )}
        </Container>
      </main>
    </div>
  );
}

/** Everyone but the account in OWNER_ROBLOX_ID, which may be the installer's other one. */
function NotSetUp({ robloxUserId }: { robloxUserId: string | null }) {
  return (
    <Stack gap="lg" className="mx-auto max-w-xl">
      <EmptyState
        title="This site isn't set up yet"
        description="Come back once its owner has signed in and set it up."
      />
      {robloxUserId ? (
        <Card className="p-5">
          <Field>
            <FieldLabel>Is this your site?</FieldLabel>
            <CopyInput value={`OWNER_ROBLOX_ID=${robloxUserId}`} name="Setting" />
            <FieldDescription>
              To set the site up with this Roblox account, add this to your .env file, or to the
              service's variables on Railway. Then restart it and reload the page.
            </FieldDescription>
          </Field>
        </Card>
      ) : null}
    </Stack>
  );
}

/** What this account can do next: join, apply, or who to ask. */
export function WayIn({ community, viewer }: { community: CommunityProfile; viewer: PublicViewer }) {
  const { membershipStatus: status, isMember } = viewer;
  const queryClient = useQueryClient();
  const askStaff = <DiscordButton url={community.discordInviteUrl} />;
  const staff = community.discordInviteUrl ? "staff on Discord" : "someone on the staff";

  if (isMember) {
    return (
      <NextStep
        title="You're a member"
        action={
          <Button asChild className="shrink-0">
            <Link to="/" onClick={() => void invalidateCommunity(queryClient)}>
              Go to Home
            </Link>
          </Button>
        }
      />
    );
  }
  if (status === "banned") {
    return (
      <NextStep
        title="You're banned"
        description={`Staff banned you, so you can't join or apply. If you think that's a mistake, ask ${staff}.`}
        action={askStaff}
      />
    );
  }
  if (status === "suspended") {
    return (
      <NextStep
        title="You're suspended"
        description={`Staff suspended you, so you can't use the site until they lift it. To find out why or for how long, ask ${staff}.`}
        action={askStaff}
      />
    );
  }

  const removed = status === "removed";
  if (community.accessMode === "application") {
    return <ApplyStep removed={removed} waiting={viewer.hasPendingApplication} community={community} />;
  }
  if (community.accessMode === "public" && !removed) return <JoinStep name={community.name} />;
  return (
    <NextStep
      title={removed ? "You're no longer a member" : "Staff add new members"}
      description={`Ask ${staff} to ${removed ? "let you back in" : "add you"}.`}
      action={askStaff}
    />
  );
}

function ApplyStep({
  removed,
  waiting,
  community
}: {
  removed: boolean;
  waiting: boolean;
  community: CommunityProfile;
}) {
  const forms = useApplyForms();

  if (waiting) {
    return (
      <NextStep
        title="Your application is in"
        description="Staff haven't decided yet."
        action={
          <Button asChild variant="secondary" className="shrink-0">
            <Link to="/apply">See your application</Link>
          </Button>
        }
      />
    );
  }
  if (forms.data?.forms.length === 0) {
    return (
      <NextStep
        title="Not taking applications right now"
        description={
          community.discordInviteUrl
            ? "Ask staff on Discord when they open again."
            : "Come back later, or ask someone on the staff."
        }
        action={<DiscordButton url={community.discordInviteUrl} />}
      />
    );
  }
  return (
    <NextStep
      title={removed ? "You're no longer a member" : "Want to join?"}
      description={
        removed ? "You can apply again." : "Answer a few questions and staff will decide."
      }
      action={
        <Button asChild className="shrink-0">
          <Link to="/apply">Apply to join</Link>
        </Button>
      }
    />
  );
}

/** Becoming a member of a community that's open to everyone. */
export function JoinStep({ name }: { name: string }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const join = useJoinCommunity();

  async function handleJoin() {
    try {
      await join.mutateAsync(undefined);
      navigate("/");
    } catch (error) {
      toast({ title: errorMessage(error), variant: "destructive" });
    }
  }

  return (
    <NextStep
      title={`Join ${name}`}
      description="Anyone can join. You're a member right away."
      action={
        <Button className="shrink-0" loading={join.isPending} onClick={handleJoin}>
          Join
        </Button>
      }
    />
  );
}
