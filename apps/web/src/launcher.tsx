import type { MemberStatus } from "@open8/types";
import { ArrowRight, LogOut, Settings2 } from "lucide-react";
import { Button, brandAssetUrl, type BrandAssetId } from "@open8/ui";
import { Brand, useSession, useSignOut } from "@open8/app-shell";

import { env } from "./env";
import { useProductAccess } from "./product-access";

type Accent = "cms" | "cad" | "radio";

interface ProductCardProps {
  accent: Accent;
  href: string;
  icon: BrandAssetId;
  label: string;
  tagline: string;
  /** When set, the product is locked and the reason is shown instead of the open affordance. */
  lockedReason?: string;
}

const accentRing: Record<Accent, string> = {
  cms: "hover:border-cms/60 focus-visible:border-cms/70",
  cad: "hover:border-cad/60 focus-visible:border-cad/70",
  radio: "hover:border-radio/60 focus-visible:border-radio/70"
};

function ProductIcon({ icon }: { icon: BrandAssetId }) {
  return (
    <img
      src={brandAssetUrl(env.cdnUrl, icon, 96)}
      alt=""
      aria-hidden
      className="size-12 shrink-0 rounded-xl ring-1 ring-inset ring-border/60"
      width={48}
      height={48}
    />
  );
}

function ProductCard({ accent, href, icon, label, tagline, lockedReason }: ProductCardProps) {
  const body = (
    <>
      <div className="flex items-start gap-4">
        <ProductIcon icon={icon} />
        <div className="min-w-0">
          <h2 className="font-semibold leading-tight">{label}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{tagline}</p>
        </div>
      </div>
      {lockedReason ? (
        <div className="mt-6 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">{lockedReason}</span>
          <a
            href={env.cmsUrl}
            className="shrink-0 text-xs font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open CMS
          </a>
        </div>
      ) : (
        <span className="mt-6 flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors group-hover:text-foreground">
          Open {label}
          <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
        </span>
      )}
    </>
  );

  const base =
    "flex min-h-40 w-full flex-col justify-between rounded-xl border border-border bg-card/60 p-5 transition duration-200 sm:w-[calc(50%-0.5rem)] lg:w-[calc((100%-2rem)/3)]";

  if (lockedReason) {
    return <div className={`${base} opacity-70`}>{body}</div>;
  }

  return (
    <a
      href={href}
      className={`group ${base} outline-none hover:-translate-y-0.5 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring ${accentRing[accent]}`}
    >
      {body}
    </a>
  );
}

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
  const displayName = session?.account.displayName ?? session?.user.name ?? "Operator";

  function gate(canAccess: boolean | undefined): string | undefined {
    if (access.isPending) return "Checking access…";
    if (access.isError) return "Access could not be checked.";
    return canAccess ? undefined : "Unlocked through a community rank.";
  }

  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-background text-foreground">
      {/* Shared brand backdrop: a ruled grid, matching the sign-in page. The
          lines are drawn with linear-gradient because that is how CSS tiles a
          1px rule — there is no colour ramp here, and no glow behind it. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(hsl(var(--border) / 0.5) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--border) / 0.5) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          WebkitMaskImage: "radial-gradient(circle at 50% 0%, black, transparent 70%)",
          maskImage: "radial-gradient(circle at 50% 0%, black, transparent 70%)"
        }}
      />

      <div className="relative">
        <header className="border-b border-border/60">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5 sm:px-8">
            <Brand wordmarkUrl={brandAssetUrl(env.cdnUrl, "open8-wordmark", 220)} />
            <div className="flex items-center gap-3">
              <span className="hidden text-sm text-muted-foreground sm:inline">{displayName}</span>
              <Button
                variant="ghost"
                size="sm"
                className="size-9 px-0"
                aria-label="Sign out"
                onClick={() => void signOut()}
              >
                <LogOut aria-hidden className="size-4" />
              </Button>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-5xl px-5 py-14 sm:px-8 sm:py-20">
          <section className="mx-auto max-w-xl text-center">
            <h1 className="text-4xl font-semibold tracking-heading sm:text-5xl">Your workspace</h1>
            <p className="mx-auto mt-4 max-w-md text-balance text-muted-foreground">
              One account for your community, live operations, and team communications.
            </p>
            <div className="mt-6 flex min-h-6 items-center justify-center text-sm text-muted-foreground">
              {access.isPending ? (
                <span>Checking access…</span>
              ) : access.isError ? (
                <button
                  type="button"
                  onClick={() => void access.refetch()}
                  className="underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Access check failed — retry
                </button>
              ) : access.data.isMember ? null : (
                <span>{notMemberMessage(access.data.membershipStatus)}</span>
              )}
            </div>
          </section>

          <section aria-label="Products" className="mt-12 flex flex-wrap justify-center gap-4">
            <ProductCard
              accent="cms"
              href={env.cmsUrl}
              icon="cms-icon"
              label="CMS"
              tagline="Members, departments, and community settings"
            />
            {access.data?.cadEnabled === false ? null : (
              <ProductCard
                accent="cad"
                href={env.cadUrl}
                icon="cad-icon"
                label="CAD"
                tagline="Dispatch, units, and live operations"
                lockedReason={gate(access.data?.canAccessCad)}
              />
            )}
            {access.data?.radioEnabled === false ? null : (
              <ProductCard
                accent="radio"
                href={env.radioUrl}
                icon="radio-icon"
                label="Radio"
                tagline="Voice channels for your team"
                lockedReason={gate(access.data?.canAccessRadio)}
              />
            )}
          </section>

          <div className="mx-auto mt-8 flex max-w-5xl flex-wrap items-center justify-center gap-x-6 gap-y-3">
            <a
              href={`${env.cmsUrl}/account`}
              className="inline-flex items-center gap-2 py-2 text-sm text-muted-foreground outline-none transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Settings2 aria-hidden className="size-4" />
              Account settings
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
