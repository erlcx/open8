import { useContext } from "react";
import { ChevronRight } from "lucide-react";
import { Button, brandAssetUrl, Card, cn, CommunityCrest, ErrorState, LoadingState } from "@open8/ui";
import { BrandingContext, useSession, useSignOut } from "@open8/app-shell";

import { env } from "./env";
import { useProductAccess, type Outside } from "./product-access";

/** Where someone who isn't a member goes from here. The CMS has the details. */
function wayIn(outside: Outside): { message: string; label: string; path: string } {
  if (outside.community === null) {
    return outside.canSetUp
      ? { message: "Your site is running. Next, tell it about your community.", label: "Set up your community", path: "/" }
      : { message: "This site isn't set up yet.", label: "Is this your site?", path: "/" };
  }
  const { membershipStatus, hasPendingApplication } = outside.viewer;
  if (membershipStatus === "suspended") {
    return { message: "You're suspended.", label: "What you can do", path: "/" };
  }
  if (membershipStatus === "banned") {
    return { message: "You're banned from this community.", label: "What you can do", path: "/" };
  }
  const message = membershipStatus === "removed" ? "You're no longer a member." : "You're not a member yet.";
  if (outside.community.accessMode === "application") {
    return hasPendingApplication
      ? { message: "Your application is in. Staff haven't decided yet.", label: "See your application", path: "/apply" }
      : { message, label: "Apply to join", path: "/apply" };
  }
  return {
    message,
    label: outside.community.accessMode === "public" && !membershipStatus ? "Join" : "How to join",
    path: "/"
  };
}

export function Launcher() {
  const { data: session } = useSession();
  const access = useProductAccess();
  const signOut = useSignOut();
  const branding = useContext(BrandingContext);
  const displayName = session?.account.displayName ?? session?.user.name;
  const member = access.data && "member" in access.data ? access.data.member : null;
  const outside = access.data && "outside" in access.data ? wayIn(access.data.outside) : null;

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-md">
        <header className="flex flex-col items-center text-center">
          {branding ? (
            <>
              <CommunityCrest
                name={branding.name}
                logoUrl={branding.logoUrl}
                className="size-20 rounded-lg text-4xl"
              />
              <h1 className="mt-5 text-balance text-2xl font-bold leading-[30px]">{branding.name}</h1>
            </>
          ) : branding === null ? (
            <h1>
              <img src={brandAssetUrl(env.cdnUrl, "open8-wordmark", 390)} alt="Open8" className="h-10 w-auto" />
            </h1>
          ) : null}
        </header>

        {access.isPending ? (
          <LoadingState label="Loading…" />
        ) : access.isError ? (
          <ErrorState
            title="Couldn't check what you can open"
            description="Open8 isn't responding."
            onRetry={() => void access.refetch()}
          />
        ) : outside ? (
          <div className="mt-3 text-center">
            <p className="text-muted-foreground">{outside.message}</p>
            <Button asChild size="lg" className="mt-6">
              <a href={`${env.cmsUrl}${outside.path}`}>{outside.label}</a>
            </Button>
          </div>
        ) : member ? (
          <Card className="mt-8">
            <nav aria-label="Apps" className="divide-y divide-border">
              <ProductRow href={`${env.cmsUrl}/`} label="CMS" tagline="Members, departments and settings" />
              {member.community.cadEnabled ? (
                <ProductRow
                  href={`${env.cadUrl}/`}
                  label="CAD"
                  tagline="Calls, units and records"
                  locked={!member.viewer.canAccessCad}
                />
              ) : null}
              {member.community.radioEnabled ? (
                <ProductRow
                  href={`${env.radioUrl}/`}
                  label="Radio"
                  tagline="Voice channels"
                  locked={!member.viewer.canAccessRadio}
                />
              ) : null}
            </nav>
          </Card>
        ) : null}

        <footer className="mt-6 flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
          {displayName ? <span className="w-full pb-1 text-center">Signed in as {displayName}</span> : null}
          <Button asChild variant="ghost" size="sm">
            <a href={`${env.cmsUrl}/account`}>Account settings</a>
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            Sign out
          </Button>
        </footer>
      </div>
    </main>
  );
}

function ProductRow({
  href,
  label,
  tagline,
  locked = false
}: {
  href: string;
  label: string;
  tagline: string;
  /** Whether none of their ranks let them open it. */
  locked?: boolean;
}) {
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block font-display text-lg font-bold leading-6">{label}</span>
      <span className="block text-sm text-muted-foreground">{locked ? "None of your ranks can use it yet" : tagline}</span>
    </span>
  );
  const row = "flex items-center gap-4 px-5 py-4";

  if (locked) return <div className={cn(row, "text-muted-foreground")}>{text}</div>;
  return (
    <a
      href={href}
      className={cn(
        row,
        "outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      )}
    >
      {text}
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
    </a>
  );
}
