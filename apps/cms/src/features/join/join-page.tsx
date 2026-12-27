import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Button, ErrorState, LoadingState, useToast } from "@open8/ui";
import { errorMessage, isBlocked } from "@open8/api-client";

import type { JoinLinkPreview } from "../../lib/api";
import { useJoinCommunity, usePublicCommunity } from "../../lib/communities";
import { useJoinLinkPreview } from "../../lib/joining";
import { usePageTitle } from "../../lib/use-page-title";
import { CommunityCard, NextStep } from "../communities/community-card";
import { WayIn } from "../communities/community-public-landing";

/** Where a join link leads. */
export function JoinPage() {
  const { code = "" } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const link = useJoinLinkPreview(code);
  const site = usePublicCommunity();
  const join = useJoinCommunity();
  usePageTitle("Join");

  if (link.isPending || site.isPending) return <LoadingState label="Loading…" />;
  if (site.isError) {
    return <ErrorState description={errorMessage(site.error)} onRetry={() => site.refetch()} />;
  }
  if (site.data.community === null) return <Navigate to="/" replace />;
  const { community, viewer } = site.data;

  if (link.isError) {
    if (!isBlocked(link.error)) {
      return <ErrorState description={errorMessage(link.error)} onRetry={() => link.refetch()} />;
    }
    return (
      <CommunityCard community={community}>
        {viewer.isMember ? null : (
          <p role="status">
            This link doesn't work any more.
            {/* A new one wouldn't work either for someone who was a member before. */}
            {viewer.membershipStatus === null ? " Ask whoever sent it for a new one." : null}
          </p>
        )}
        <WayIn community={community} viewer={viewer} />
      </CommunityCard>
    );
  }

  async function handleJoin() {
    try {
      await join.mutateAsync(code);
      navigate("/");
    } catch (error) {
      toast({ title: errorMessage(error), variant: "destructive" });
      // It may have run out just now.
      void link.refetch();
    }
  }

  return (
    <CommunityCard community={community}>
      {link.data.membershipStatus ? (
        <WayIn community={community} viewer={viewer} />
      ) : (
        <NextStep
          title={destination(link.data)}
          action={
            <Button className="shrink-0" loading={join.isPending} onClick={handleJoin}>
              Join
            </Button>
          }
        />
      )}
    </CommunityCard>
  );
}

function destination({ department, rank }: JoinLinkPreview) {
  if (!department) return "You'll be a member right away";
  return `You'll join ${department.shortName ?? department.name}${rank ? ` as ${rank.name}` : ""}`;
}
