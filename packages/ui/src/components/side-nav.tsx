import * as React from "react";
import { Slot, Slottable } from "@radix-ui/react-slot";

import { cn } from "../lib/utils";
import { Badge } from "./badge";

/**
 * The nav rail. It sits *below* the page rather than above it — a darker
 * surface behind a hairline — so the content area reads as the lit plane.
 */
export const SideNav = React.forwardRef<HTMLElement, React.ComponentPropsWithoutRef<"nav">>(
  ({ className, ...props }, ref) => (
    <nav
      ref={ref}
      className={cn(
        "flex h-full w-60 flex-col border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground",
        className,
      )}
      {...props}
    />
  ),
);
SideNav.displayName = "SideNav";

export interface SideNavSectionProps extends React.ComponentPropsWithoutRef<"div"> {
  label?: string;
}

/**
 * A titled group of nav items. Labelled groups are ruled off from the one
 * above, which turns a long nav into a readable index rather than a list that
 * happens to have headings in it.
 */
export function SideNavSection({ className, label, children, ...props }: SideNavSectionProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 py-1",
        label && "mt-3 border-t border-sidebar-border pt-4 first:mt-0 first:border-t-0 first:pt-1",
        className,
      )}
      {...props}
    >
      {label ? <div className="text-label px-3 pb-2">{label}</div> : null}
      {children}
    </div>
  );
}

export interface SideNavItemProps extends React.ComponentPropsWithoutRef<"a"> {
  /** Render as the passed child (e.g. a router `<Link>`) instead of `<a>`. */
  asChild?: boolean;
  active?: boolean;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
}

export const SideNavItem = React.forwardRef<HTMLAnchorElement, SideNavItemProps>(
  ({ className, asChild = false, active = false, icon, badge, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "a";
    return (
      <Comp
        ref={ref}
        data-active={active || undefined}
        aria-current={active ? "page" : undefined}
        className={cn(
          // Every item carries a transparent left rule so the marker on the
          // active item costs no horizontal shift. The marker is the app's own
          // accent (--info), which is how each product signs its navigation.
          "group flex items-center gap-2.5 border-l-2 border-transparent px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
          active
            ? "border-l-info bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
          className,
        )}
        {...props}
      >
        {icon ? <span className="shrink-0 text-current">{icon}</span> : null}
        <Slottable child={children}>
          {(content) => <span className="flex-1 truncate">{content}</span>}
        </Slottable>
        {badge != null ? (
          typeof badge === "string" || typeof badge === "number" ? (
            <Badge variant="neutral">{badge}</Badge>
          ) : (
            badge
          )
        ) : null}
      </Comp>
    );
  },
);
SideNavItem.displayName = "SideNavItem";
