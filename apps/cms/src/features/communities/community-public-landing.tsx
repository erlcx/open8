import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Badge,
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
import { communityAccessModeLabels as accessModeLabel } from "@open8/types";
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
              Put this line in your .env file to set the site up with this Roblox account. Then
              restart and reload the page.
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
    <Stack gap="lg" className="mx-auto max-w-2xl">
      <Card className="overflow-hidden p-0">
        <div className="relative h-32 w-full">
          {community.bannerUrl ? (
            <img src={community.bannerUrl} alt="" className="size-full object-cover" />
          ) : (
            <div className="size-full border-b border-border bg-muted" />
          )}
          <div className="absolute -bottom-6 left-6">
            <CommunityCrest
              name={community.name}
              logoUrl={community.logoUrl}
              className="size-20 rounded-lg text-4xl"
            />
          </div>
        </div>
        <div className="px-6 pb-6 pt-10">
          <div className="flex items-start justify-between gap-3">
            <h1 className="truncate text-xl font-semibold text-foreground">{community.name}</h1>
            <Badge variant="outline">{accessModeLabel[community.accessMode]}</Badge>
          </div>
          {community.region ? (
            <p className="mt-1 text-xs text-muted-foreground">{community.region}</p>
          ) : null}
          {community.description ? (
            <p className="mt-3 text-sm text-muted-foreground">{community.description}</p>
          ) : null}
        </div>
      </Card>

      <JoinOrApplyCard community={community} viewer={viewer} />
    </Stack>
  );
}

function JoinOrApplyCard({ community, viewer }: PublicCommunityViewProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const join = useJoinCommunity();
  const status = viewer.membershipStatus;

  // Edge: they became a member since the detail route errored — send them in.
  if (viewer.isMember) {
    return (
      <ActionCard
        title="You're a member"
        description="You already have access to this community."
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
      <ActionCard
        title="You're banned"
        description="You've been banned from this community and can't rejoin."
      />
    );
  }
  if (status === "suspended") {
    return (
      <ActionCard
        title="Membership suspended"
        description="Your access to this community is currently suspended. A community admin can restore it."
      />
    );
  }

  // From here the viewer is a fresh non-member (null status) or a removed
  // ex-member — both may (re)join. `removed` gets "re-" copy.
  const removed = status === "removed";

  if (community.accessMode === "private") {
    return (
      <ActionCard
        title={removed ? "You're no longer a member" : "Invite only"}
        description="Staff add members to this community directly."
      />
    );
  }

  if (community.accessMode === "application") {
    if (viewer.hasPendingApplication) {
      return (
        <ActionCard
          title="Application in review"
          description="You have an application to this community awaiting a decision."
          action={
            <Button asChild variant="outline" className="shrink-0">
              <Link to="/apply">View status</Link>
            </Button>
          }
        />
      );
    }

    return (
      <ActionCard
        title={removed ? "Reapply to join" : "Apply to join"}
        description={
          removed
            ? "You're no longer a member. You can apply again to rejoin."
            : "This community accepts new members by application. Fill out a form to apply."
        }
        action={
          <Button asChild className="shrink-0">
            <Link to="/apply">{removed ? "Reapply" : "Apply"}</Link>
          </Button>
        }
      />
    );
  }

  // Public community. Self-join only works for a fresh account — once a membership
  // exists (even removed) the join route rejects it, so an ex-member needs an admin.
  if (removed) {
    return (
      <ActionCard
        title="You're no longer a member"
        description="Ask a community admin to restore your access to this community."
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
    <ActionCard
      title="Join this community"
      description="This is a public community — join instantly to get access."
      action={
        <Button className="shrink-0" loading={join.isPending} onClick={handleJoin}>
          Join
        </Button>
      }
    />
  );
}

function ActionCard({
  title,
  description,
  action
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="font-medium text-foreground">{title}</span>
          <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
        </div>
        {action ?? null}
      </div>
    </Card>
  );
}
