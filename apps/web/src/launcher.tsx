import { useContext } from "react";
import type { MemberStatus } from "@open8/types";
import { ChevronRight } from "lucide-react";
import { Button, brandAssetUrl, Card, cn, CommunityCrest } from "@open8/ui";
import { BrandingContext, useSession, useSignOut } from "@open8/app-shell";

import { env } from "./env";
import { useProductAccess } from "./product-access";

function notMemberMessage(status: MemberStatus | null) {
  switch (status) {
    case "suspended":
      return "Your membership is suspended. A community admin can restore it.";
    case "banned":
      return "You're banned from this community.";
    case "removed":
      return "You're no longer a member. Open the CMS to see how to come back.";
    default:
      return "You're not a member yet. Open the CMS to join.";
  }
}

export function Launcher() {
  const { data: session } = useSession();
  const access = useProductAccess();
  const signOut = useSignOut();
  const branding = useContext(BrandingContext);
  const displayName = session?.account.displayName ?? session?.user.name;

  function lockedReason(canAccess: boolean | undefined): string | undefined {
    if (access.isPending) return "Checking access…";
    if (access.isError) return "Couldn't check your access";
    if (canAccess) return undefined;
    return access.data.isMember ? "None of your ranks can use it yet" : "Members only";
  }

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
          {access.isError ? (
            <p className="mt-3 text-muted-foreground">
              Couldn't check what you can open.{" "}
              <button
                type="button"
                onClick={() => void access.refetch()}
                className="rounded font-semibold text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Try again
              </button>
            </p>
          ) : access.data && !access.data.isMember ? (
            <p className="mt-3 text-muted-foreground">
              {notMemberMessage(access.data.membershipStatus)}
            </p>
          ) : null}
        </header>

        <Card className="mt-8 overflow-hidden">
          <nav aria-label="Apps" className="divide-y divide-border">
            <ProductRow href={env.cmsUrl} label="CMS" tagline="Members, departments and settings" />
            {access.data?.cadEnabled === false ? null : (
              <ProductRow
                href={env.cadUrl}
                label="CAD"
                tagline="Calls, units and records"
                lockedReason={lockedReason(access.data?.canAccessCad)}
              />
            )}
            {access.data?.radioEnabled === false ? null : (
              <ProductRow
                href={env.radioUrl}
                label="Radio"
                tagline="Voice channels"
                lockedReason={lockedReason(access.data?.canAccessRadio)}
              />
            )}
          </nav>
        </Card>

        <footer className="mt-4 flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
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
  lockedReason
}: {
  href: string;
  label: string;
  tagline: string;
  /** Why it can't be opened, shown in place of what it does. */
  lockedReason?: string;
}) {
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block font-display text-lg font-bold leading-6">{label}</span>
      <span className="block text-sm text-muted-foreground">{lockedReason ?? tagline}</span>
    </span>
  );
  const row = "flex items-center gap-4 px-5 py-4";

  if (lockedReason) return <div className={cn(row, "text-muted-foreground")}>{text}</div>;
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
