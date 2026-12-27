import { PowerOff, ShieldX } from "lucide-react";
import { Button, Container, EmptyState, ErrorState, Forbidden, LoadingState } from "@open8/ui";

import { CadTopBar } from "../../components/cad-top-bar";
import { useCadBootstrap } from "../../lib/cad";
import { ApiError } from "../../lib/api";
import { env } from "../../lib/env";
import { errorMessage, isForbidden, isProductOff } from "@open8/api-client";
import { Workspace } from "./workspace";

/**
 * The CAD entry. Owns the real auth / membership / CAD-access gating: a granted member gets the persistent workspace
 * shell; everyone else gets an honest loading / forbidden / not-found / no-access
 * state. Suspended/removed/banned members are already 403'd at the community gate.
 */
export function CadLayout() {
  const query = useCadBootstrap();

  const access = query.data?.cad;

  // Granted: the workspace shell renders its own (full) Top Bar and stays mounted
  // through failed refetches, unless one says the member can't be here anymore.
  if (access?.canAccess && !isRefusal(query.error)) {
    return <Workspace access={access} dispatch={query.data?.dispatch ?? null} />;
  }

  // Otherwise a minimal shell around the gating state.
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

function isRefusal(error: unknown): boolean {
  return error instanceof ApiError && ["unauthorized", "forbidden", "not_found"].includes(error.code);
}

/** Joining, applying and first-time setup all live in the CMS. */
function NotAMember() {
  return (
    <EmptyState
      icon={<ShieldX aria-hidden />}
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
      icon={<PowerOff aria-hidden />}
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
      icon={<ShieldX aria-hidden />}
      title="No CAD access"
      description="Your ranks in this community don't include CAD access yet. Ask a community admin to grant the CAD permissions for your role."
      action={<OpenCmsButton />}
    />
  );
}
