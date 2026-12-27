import type { ReactNode } from "react";
import { LogOut, UserCog } from "lucide-react";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PersonAvatar,
  TopNav,
  TopNavBrand,
  TopNavSpacer
} from "@open8/ui";

import { useSession, useSignOut } from "./auth";
import { Brand } from "./branding";
import { isDesktopShell } from "./desktop";
import { PRODUCT_LABEL, type ProductKey } from "./products";

/** The slice of `GET /v1/community` this bar needs. */
export interface TopBarDetail {
  viewer: {
    canAccessCad: boolean;
    canAccessRadio: boolean;
  };
}

export interface AppTopBarProps {
  /** Which product is rendering — it's the one marked in the switcher. */
  product: ProductKey;
  /** This product's wordmark, shown until the community is set up. */
  logoUrl: string;
  /** Base URL of each product, for cross-app navigation. */
  productUrls: Record<ProductKey, string>;
  /** `undefined` while loading and for anyone who isn't a member. */
  detail: TopBarDetail | undefined;
  /** Clicking the community's name. */
  onHome: () => void;
  /** In-app account settings; omitted where the product has no such route. */
  onAccountSettings?: () => void;
  /** Sign out, then send the member wherever this app wants them. */
  onSignOut: () => void | Promise<void>;
  /** Centred content, e.g. CAD's duty widget. */
  centerSlot?: ReactNode;
  /** Right-aligned status, e.g. Radio's connection strip. */
  statusSlot?: ReactNode;
}

const PRODUCTS: ProductKey[] = ["cms", "cad", "radio"];

/**
 * The one top bar for the CMS, the CAD and the Radio, with the way between them.
 *
 * Inside the Open8 desktop shell the native chrome does that job, so only the slots stay,
 * in a slim row of their own: they have nowhere else to go.
 */
export function AppTopBar({
  product,
  logoUrl,
  productUrls,
  detail,
  onHome,
  onAccountSettings,
  onSignOut,
  centerSlot,
  statusSlot
}: AppTopBarProps) {
  const { data: session } = useSession();
  const signOut = useSignOut();

  const email = session?.user?.email ?? null;
  const name = session?.user?.name || email || "Account";
  const robloxUsername = session?.account?.robloxUsername ?? null;

  // The CMS is open to every member; CAD and Radio are permission-gated.
  const canOpen: Record<ProductKey, boolean> = {
    cms: Boolean(detail),
    cad: detail?.viewer.canAccessCad ?? false,
    radio: detail?.viewer.canAccessRadio ?? false
  };
  const products = PRODUCTS.filter((key) => key === product || canOpen[key]);

  if (isDesktopShell()) {
    if (!centerSlot && !statusSlot) return null;
    return (
      <div className="flex h-11 shrink-0 items-center gap-4 bg-card px-4">
        <div className="flex min-w-0 flex-1 justify-center">{centerSlot}</div>
        {statusSlot}
      </div>
    );
  }

  return (
    <TopNav className="shrink-0 px-0">
      {/* Padding matches `Container` so the logo lines up with the page's first column. */}
      <div className="flex h-full w-full items-center gap-4 px-4 sm:px-6 lg:px-8">
        <TopNavBrand className="min-w-0">
          <button
            type="button"
            onClick={onHome}
            className="flex min-w-0 items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Brand wordmarkUrl={logoUrl} />
          </button>
        </TopNavBrand>

        {products.length > 1 ? (
          <nav aria-label="Products" className="flex shrink-0 gap-0.5">
            {products.map((key) => (
              // A different app, so a full page load.
              <a
                key={key}
                href={productUrls[key]}
                aria-current={key === product ? "true" : undefined}
                className={cn(
                  "rounded px-3 py-1.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  key === product
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {PRODUCT_LABEL[key]}
              </a>
            ))}
          </nav>
        ) : null}

        {centerSlot ? <div className="flex min-w-0 flex-1 justify-center">{centerSlot}</div> : <TopNavSpacer />}

        {statusSlot}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-full pl-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Account menu"
            >
              <span className="hidden max-w-[12rem] truncate text-sm font-medium sm:inline">{name}</span>
              <PersonAvatar size="md" name={name} src={session?.user?.image} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[12rem]">
            <DropdownMenuLabel>
              <div className="flex flex-col">
                <span className="truncate font-medium">{name}</span>
                {robloxUsername ? (
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    @{robloxUsername}
                  </span>
                ) : null}
                {email ? (
                  <span className="truncate text-xs font-normal text-muted-foreground">{email}</span>
                ) : null}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {onAccountSettings ? (
              <DropdownMenuItem onSelect={onAccountSettings}>
                <UserCog aria-hidden />
                Account settings
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onSelect={async () => {
                await signOut();
                await onSignOut();
              }}
            >
              <LogOut aria-hidden />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </TopNav>
  );
}
