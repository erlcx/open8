import { useEffect, useState } from "react";
import { Outlet, useLocation, useOutletContext } from "react-router-dom";
import { Eye, Menu } from "lucide-react";
import {
  Button,
  Container,
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  ErrorState,
  IconButton,
  LoadingState
} from "@open8/ui";

import { AppHeader } from "../../components/app-header";
import { CommunityNav } from "../../components/community-nav";
import { useCommunity } from "../../lib/communities";
import { errorMessage } from "@open8/api-client";
import { ApiError, type CommunityDetail } from "../../lib/api";
import { CommunityPublicLanding } from "./community-public-landing";
import { useViewAs } from "./view-as-context";

export type CommunityContext = CommunityDetail;

/** Access the loaded community detail from any route nested under the layout. */
export function useCommunityContext() {
  return useOutletContext<CommunityContext>();
}

export function CommunityLayout() {
  const query = useCommunity();
  const viewAs = useViewAs();
  const { pathname } = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  // Below `md` the menu is in a drawer. Close it once a link inside has taken you somewhere.
  useEffect(() => setNavOpen(false), [pathname]);

  const preview = query.data?.preview;
  const { active, rankId, exit } = viewAs;

  // If the server didn't honor our preview (eligibility lost, or the rank was
  // removed), drop it so the banner and view return to the truth.
  useEffect(() => {
    if (!preview || !active) {
      return;
    }
    if (!preview.canUse || preview.activeRankId !== rankId) {
      exit();
    }
  }, [preview, active, rankId, exit]);

  // A site nobody has set up yet or a non-member (404), or a member whose access is
  // blocked: suspended, removed, or banned (403). Rather than dead-ending, show the
  // landing, which offers whatever this account can do next.
  if (
    query.isError &&
    query.error instanceof ApiError &&
    (query.error.code === "not_found" || query.error.code === "forbidden")
  ) {
    return <CommunityPublicLanding />;
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:underline"
      >
        Skip to content
      </a>
      <AppHeader
        menu={
          query.data ? (
            <IconButton label="Open menu" variant="ghost" onClick={() => setNavOpen(true)}>
              <Menu />
            </IconButton>
          ) : undefined
        }
      />

      {active ? (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-b border-warning/30 bg-warning/10 px-4 py-2 text-sm">
          <Eye aria-hidden className="size-4 text-warning" />
          <span>
            Viewing as <strong className="font-semibold">{viewAs.label ?? "another rank"}</strong>. You can't
            change anything.
          </span>
          <Button size="sm" variant="outline" onClick={exit}>
            Exit preview
          </Button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside className="hidden shrink-0 md:block">
          {query.data ? <CommunityNav {...query.data} /> : null}
        </aside>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden outline-none">
          <Container className="py-6 md:py-8">
            {query.isPending ? (
              <LoadingState label="Loading community…" />
            ) : query.isError ? (
              // not_found and forbidden are handled above by the public landing;
              // anything left here is an unexpected failure.
              <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
            ) : (
              <Outlet context={query.data} />
            )}
          </Container>
        </main>
      </div>

      <Drawer open={navOpen} onOpenChange={setNavOpen}>
        <DrawerContent side="left" className="w-72 gap-0 p-0" aria-describedby={undefined}>
          <DrawerHeader className="px-6 pb-1 pr-10 pt-4">
            <DrawerTitle className="break-words">{query.data?.community.name ?? "Menu"}</DrawerTitle>
          </DrawerHeader>
          {query.data ? <CommunityNav {...query.data} /> : null}
        </DrawerContent>
      </Drawer>
    </div>
  );
}
