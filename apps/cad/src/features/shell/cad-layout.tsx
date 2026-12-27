import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Button, Container, EmptyState, ErrorState, Forbidden, LoadingState } from "@open8/ui";

import { CadTopBar } from "../../components/cad-top-bar";
import { useCadBootstrap } from "../../lib/cad";
import { ApiError } from "../../lib/api";
import { env } from "../../lib/env";
import { errorMessage, isForbidden, isProductOff } from "@open8/api-client";
import { homePath } from "../../lib/access";
import { Alerts } from "../../lib/alerts";
import type { CadAccess, CadDispatchSnapshot } from "../../lib/api";
import { CadOptionsProvider } from "../../lib/cad-options";
import { DispatchRealtimeProvider } from "../live/dispatch-realtime";
import { LiveStateProvider } from "../live/live-state";
import { LiveStatusIndicator } from "../live/live-status";
import { CadProvider, useCad } from "./cad-context";
import { CadNav } from "./cad-nav";
import { TopBarDuty, TopBarSearch } from "./top-bar-extras";

/** Everything behind the CAD's sign-in: its screens, or why this person can't open it. */
export function CadLayout() {
  const query = useCadBootstrap();

  const access = query.data?.cad;

  // Stays up through failed refetches, unless one says they can't be here anymore.
  if (access?.canAccess && !isRefusal(query.error)) {
    return <Cad access={access} dispatch={query.data?.dispatch ?? null} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <CadTopBar />
      <main className="flex-1 overflow-x-hidden">
        <Container className="py-8">
          {query.isPending ? (
            <LoadingState label="Loading the CAD…" />
          ) : query.isError ? (
            isProductOff(query.error) ? (
              <CadIsOff />
            ) : isForbidden(query.error) ? (
              <Forbidden description="You don't have access to this community." />
            ) : query.error instanceof ApiError && query.error.code === "not_found" ? (
              <NotAMember />
            ) : (
              <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
            )
          ) : (
            <NoCadAccess />
          )}
        </Container>
      </main>
    </div>
  );
}

function Cad({ access, dispatch }: { access: CadAccess; dispatch: CadDispatchSnapshot | null }) {
  return (
    <CadProvider value={access}>
      <CadOptionsProvider access={access}>
        <LiveStateProvider>
          <DispatchRealtimeProvider initial={dispatch}>
            <Shell access={access} />
          </DispatchRealtimeProvider>
        </LiveStateProvider>
      </CadOptionsProvider>
    </CadProvider>
  );
}

function Shell({ access }: { access: CadAccess }) {
  // A part of the board on a second screen has no use for the rest of the CAD.
  const alone = useLocation().pathname.startsWith("/windows/");
  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      {alone ? null : (
        <>
          <Alerts />
          <CadTopBar
            navSlot={<CadNav access={access} className="hidden h-full lg:flex" />}
            centerSlot={<TopBarSearch />}
            statusSlot={
              <>
                <LiveStatusIndicator />
                <TopBarDuty />
              </>
            }
          />
          <CadNav access={access} className="flex h-10 shrink-0 overflow-x-auto bg-card px-1 lg:hidden" />
        </>
      )}
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}

/** `/cad` itself: the screen this member works on. */
export function CadHome() {
  const to = homePath(useCad());
  if (to) return <Navigate to={to} replace />;
  return (
    <Container className="py-8">
      <EmptyState
        title="Nothing to do here yet"
        description="Your ranks open the CAD, but none of its screens. Ask staff to add dispatch, patrol or records to one of them."
      />
    </Container>
  );
}

function isRefusal(error: unknown): boolean {
  return error instanceof ApiError && ["unauthorized", "forbidden", "not_found"].includes(error.code);
}

/** Joining, applying and first-time setup all live in the CMS. */
function NotAMember() {
  return (
    <EmptyState
      title="You're not a member yet"
      description="Join the community in the CMS, then come back."
      action={<OpenCmsButton />}
    />
  );
}

function OpenCmsButton() {
  return (
    <Button variant="outline" size="sm" onClick={() => window.location.assign(env.cmsUrl)}>
      Open CMS
    </Button>
  );
}

function CadIsOff() {
  return (
    <EmptyState
      title="The CAD is turned off"
      description="A community admin can turn it back on in the CMS settings."
      action={<OpenCmsButton />}
    />
  );
}

/** Active member who simply hasn't been granted CAD access by their ranks. */
function NoCadAccess() {
  return (
    <EmptyState
      title="No CAD access"
      description="None of your ranks can use the CAD yet. Ask staff to add it to one of them."
      action={<OpenCmsButton />}
    />
  );
}
