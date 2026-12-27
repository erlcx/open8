import { PowerOff, ShieldX } from "lucide-react";
import { Button, Container, EmptyState, ErrorState, Forbidden, LoadingState } from "@open8/ui";

import { RadioTopBar } from "../../components/radio-top-bar";
import { useRadioTree } from "../../lib/radio";
import { ApiError } from "../../lib/api";
import { env } from "../../lib/env";
import {
  errorMessage,
  isForbidden,
  isProductAccessDenied,
  isProductOff
} from "@open8/api-client";
import { RadioWorkspace } from "./radio-workspace";

/**
 * The Radio entry. Owns the real auth / membership / radio-access gating: a member who holds `radio.access` (or a radio staff perm)
 * gets the workspace; everyone else gets an honest loading / forbidden / not-found /
 * no-access state. Suspended/removed/banned members are already 403'd at the
 * community gate; a member without any radio permission gets a clean 403 here.
 */
export function RadioLayout() {
  const query = useRadioTree();

  // Granted: the workspace shell renders its own Top Bar and stays mounted. It reads
  // the same cached tree query so it updates live without remounting (and the voice
  // connection persists) across refetches, even failed ones. Leaving it hangs up, which
  // is what losing access or turning Radio off should do.
  const refused = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  if (query.data && !refused) {
    return <RadioWorkspace />;
  }

  // Otherwise a minimal shell around the gating state.
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <RadioTopBar />
      <main className="flex-1 overflow-x-hidden">
        <Container className="py-8">
          {query.isPending ? (
            <LoadingState label="Loading the Radio…" />
          ) : isProductOff(query.error) ? (
            <RadioIsOff />
          ) : isProductAccessDenied(query.error) ? (
            <NoRadioAccess />
          ) : isForbidden(query.error) ? (
            // A plain 403 from the community gate means the membership itself is
            // blocked (suspended, removed, banned) — not a missing Radio permission.
            <Forbidden description="You don't have access to this community." />
          ) : query.error instanceof ApiError && query.error.code === "not_found" ? (
            <NotAMember />
          ) : (
            <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
          )}
        </Container>
      </main>
    </div>
  );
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

function RadioIsOff() {
  return (
    <EmptyState
      icon={<PowerOff aria-hidden />}
      title="Radio is turned off"
      description="A community admin can turn it back on in the CMS settings."
      action={<OpenCmsButton />}
    />
  );
}

/** Active member whose ranks simply don't grant Radio access. */
function NoRadioAccess() {
  return (
    <EmptyState
      icon={<ShieldX aria-hidden />}
      title="No Radio access"
      description="Your ranks in this community don't include Radio access yet. Ask a community admin to grant the Radio permissions for your role."
      action={<OpenCmsButton />}
    />
  );
}
