import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Container,
  EmptyState,
  CommunityCrest,
  ErrorState,
  Field,
  FieldDescription,
  FieldLabel,
  LoadingState,
  Stack,
  useToast
} from "@open8/ui";

import { AppHeader } from "../../components/app-header";
import { CopyInput } from "../../components/copy-input";
import type { CommunityProfile, PublicViewer } from "../../lib/api";
import { usePublicCommunity, useJoinCommunity } from "../../lib/communities";
import { invalidateCommunity } from "../../lib/query-keys";
import { errorMessage } from "@open8/api-client";
import { CommunitySetupPage } from "./community-setup-page";

/**
 * What a signed-in account sees when it can't open the workspace: first-time setup
 * for the owner of a new site, otherwise the community's profile with the right way
 * in. That's an instant "Join" for a `public` community and "Apply" for one that
 * takes applications.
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
            <PublicCommunityView community={query.data.community} viewer={query.data.viewer} />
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
              To set the site up with this Roblox account, put this line in your .env file, restart
              and reload the page.
            </FieldDescription>
          </Field>
        </Card>
      ) : null}
    </Stack>
  );
}

interface PublicCommunityViewProps {
  community: CommunityProfile;
  viewer: PublicViewer;
}

function PublicCommunityView({ community, viewer }: PublicCommunityViewProps) {
  return (
    <Card className="mx-auto max-w-xl">
      {community.bannerUrl ? (
        <img src={community.bannerUrl} alt="" className="h-36 w-full object-cover" />
      ) : null}
      <Stack gap="lg" className="p-6">
        <div className="flex items-center gap-4">
          <CommunityCrest
            name={community.name}
            logoUrl={community.logoUrl}
            className="size-14 rounded-lg text-2xl"
          />
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold leading-[30px]">{community.name}</h1>
            {community.region ? (
              <p className="text-sm text-muted-foreground">{community.region}</p>
            ) : null}
          </div>
        </div>
        {community.description ? <p className="text-sm">{community.description}</p> : null}
        <WayIn community={community} viewer={viewer} />
      </Stack>
    </Card>
  );
}

/** What this account can do next: join, apply, or nothing until staff act. */
function WayIn({ community, viewer }: PublicCommunityViewProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const join = useJoinCommunity();
  const status = viewer.membershipStatus;

  // Edge: they became a member since the detail route errored — send them in.
  if (viewer.isMember) {
    return (
      <NextStep
        title="You're a member"
        
        action={
          <Button className="shrink-0" onClick={() => invalidateCommunity(queryClient)}>
            Go to community
          </Button>
        }
      />
    );
  }

  // Blocked statuses can't get back in on their own.
  if (status === "banned") {
    return (
      <NextStep
        title="You're banned"
        description="You can't rejoin this community."
      />
    );
  }
  if (status === "suspended") {
    return (
      <NextStep
        title="You're suspended"
        description="Staff can lift the suspension. Until then you can't open the community."
      />
    );
  }

  // From here the viewer is a fresh non-member (null status) or a removed
  // ex-member — both may (re)join. `removed` gets "re-" copy.
  const removed = status === "removed";

  if (community.accessMode === "private") {
    return (
      <NextStep
        title={removed ? "You're no longer a member" : "Invite only"}
        description="Staff add new members themselves."
      />
    );
  }

  if (community.accessMode === "application") {
    if (viewer.hasPendingApplication) {
      return (
        <NextStep
          title="Your application is being reviewed"
          description="Staff haven't decided on it yet."
          action={
            <Button asChild variant="secondary" className="shrink-0">
              <Link to="/apply">View status</Link>
            </Button>
          }
        />
      );
    }

    return (
      <NextStep
        title={removed ? "Apply again" : "Apply to join"}
        description={
          removed
            ? "You're no longer a member, but you can apply again."
            : "Fill in a form and staff will get back to you."
        }
        action={
          <Button asChild className="shrink-0">
            <Link to="/apply">Apply</Link>
          </Button>
        }
      />
    );
  }

  // Public community. Self-join only works for a fresh account — once a membership
  // exists (even removed) the join route rejects it, so an ex-member needs an admin.
  if (removed) {
    return (
      <NextStep
        title="You're no longer a member"
        description="Ask staff to let you back in."
      />
    );
  }

  function handleJoin() {
    join.mutate(undefined, {
      onSuccess: () => toast({ title: `Joined ${community.name}`, variant: "success" }),
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <NextStep
      title="Join this community"
      description="Anyone can join. You'll be a member right away."
      action={
        <Button className="shrink-0" loading={join.isPending} onClick={handleJoin}>
          Join
        </Button>
      }
    />
  );
}

function NextStep({
  title,
  description,
  action
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
      <div className="min-w-0 flex-1 basis-56 text-sm">
        <p className="font-semibold">{title}</p>
        {description ? <p className="mt-0.5 text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
