import type { ReactNode } from "react";
import { LayoutDashboard, LogOut, Radio, Siren, UserCog } from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  TopNav,
  TopNavBrand,
  TopNavSpacer
} from "@openten8/ui";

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
  /** Which product is rendering — it's left out of its own product switcher. */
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

const PRODUCT_ICON: Record<ProductKey, ReactNode> = {
  cms: <LayoutDashboard aria-hidden />,
  cad: <Siren aria-hidden />,
  radio: <Radio aria-hidden />
};
const OTHER_PRODUCTS: Record<ProductKey, ProductKey[]> = {
  cms: ["cad", "radio"],
  cad: ["cms", "radio"],
  radio: ["cms", "cad"]
};

/**
 * The one top bar for the CMS, the CAD and the Radio.
 *
 * These were three ~180-line files that had drifted apart in ways users could see:
 * each offered a different subset of the other products (the CMS had no route to
 * Radio at all), and only one of them gated those links on whether the member could
 * actually open the destination. Per-product differences are now just props — the
 * wordmark and the optional centre/status slots.
 *
 * Inside the OpenTen8 desktop shell the native chrome owns the brand, the product
 * switcher and the account menu, so the web bar stands down — but the slots have no
 * other mount point, so they keep a slim row of their own.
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
  const initials = name.slice(0, 2).toUpperCase();

  // The CMS is open to every member; CAD and Radio are permission-gated.
  const canOpen: Record<ProductKey, boolean> = {
    cms: Boolean(detail),
    cad: detail?.viewer.canAccessCad ?? false,
    radio: detail?.viewer.canAccessRadio ?? false
  };
  const otherProducts = OTHER_PRODUCTS[product].filter((key) => canOpen[key]);

  if (isDesktopShell()) {
    if (!centerSlot && !statusSlot) return null;
    return (
      <div className="flex h-11 shrink-0 items-center gap-4 border-b border-border px-4">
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
            <Brand product={product} wordmarkUrl={logoUrl} />
          </button>
        </TopNavBrand>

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
              <Avatar size="sm">
                {session?.user?.image ? <AvatarImage src={session.user.image} alt={name} /> : null}
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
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
            {otherProducts.length > 0 ? <DropdownMenuSeparator /> : null}
            {otherProducts.map((key) => (
              <DropdownMenuItem
                key={key}
                // A different app, so a full page load.
                onSelect={() => window.location.assign(productUrls[key])}
              >
                {PRODUCT_ICON[key]}
                Switch to {PRODUCT_LABEL[key]}
              </DropdownMenuItem>
            ))}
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
