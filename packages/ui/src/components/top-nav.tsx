import * as React from "react";
import { Slot } from "@radix-ui/react-slot";

import { cn } from "../lib/utils";

/** Sticky top navigation bar. Compose with TopNavBrand / TopNavItem / etc. */
export const TopNav = React.forwardRef<HTMLElement, React.ComponentPropsWithoutRef<"header">>(
  ({ className, ...props }, ref) => (
    <header
      ref={ref}
      className={cn(
        "sticky top-0 z-30 flex h-14 items-center gap-6 border-b border-border bg-background/95 px-4 backdrop-blur-xl supports-[backdrop-filter]:bg-background/80 sm:px-6",
        className,
      )}
      {...props}
    />
  ),
);
TopNav.displayName = "TopNav";

export function TopNavBrand({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return <div className={cn("flex items-center gap-2 font-semibold tracking-heading", className)} {...props} />;
}

export function TopNavItems({ className, ...props }: React.ComponentPropsWithoutRef<"nav">) {
  return <nav className={cn("flex h-full items-center gap-6", className)} {...props} />;
}

/** Pushes following items to the right side of the bar. */
export function TopNavSpacer() {
  return <div className="flex-1" />;
}

export interface TopNavItemProps extends React.ComponentPropsWithoutRef<"a"> {
  asChild?: boolean;
  active?: boolean;
}

export const TopNavItem = React.forwardRef<HTMLAnchorElement, TopNavItemProps>(
  ({ className, asChild = false, active = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "a";
    return (
      <Comp
        ref={ref}
        data-active={active || undefined}
        aria-current={active ? "page" : undefined}
        className={cn(
          // Marked by a rule along the bar's own bottom edge rather than by a
          // filled pill — the same underline idiom as Tabs, so "where am I"
          // reads identically whether the nav is horizontal or tabbed.
          "relative inline-flex h-full items-center gap-2 text-sm font-medium outline-none transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-transparent focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
          active ? "text-foreground after:bg-info" : "text-muted-foreground hover:text-foreground",
          className,
        )}
        {...props}
      />
    );
  },
);
TopNavItem.displayName = "TopNavItem";
