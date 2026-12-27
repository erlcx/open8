import { Outlet } from "react-router-dom";
import { Container, LoadingState } from "@open8/ui";

import { CommunityLayout } from "../features/communities/community-layout";
import { useCommunity } from "../lib/communities";
import { AppHeader } from "./app-header";

/** The top bar and a page, for people who can't open the community. */
export function OutsideLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <AppHeader />
      <main className="flex-1">
        <Container className="py-8">
          <Outlet />
        </Container>
      </main>
    </div>
  );
}

/** For pages everyone signed in can open: members keep the menu beside them. */
export function OpenLayout() {
  const community = useCommunity();
  if (community.data) return <CommunityLayout />;
  // Asking again after a refusal also counts as pending. The page has to stay up then: it may
  // hold a half-written application.
  if (community.isPending && community.errorUpdateCount === 0) {
    return <LoadingState label="Loading…" className="min-h-screen" />;
  }
  return <OutsideLayout />;
}
