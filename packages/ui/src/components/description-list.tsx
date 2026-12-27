import * as React from "react";

import { cn } from "../lib/utils";

/**
 * Key/value layout for detail/record views (member profile, civilian record).
 * Compose with `DescriptionItem`, or pass `items` for the common case.
 */
export interface DescriptionListProps extends React.ComponentPropsWithoutRef<"dl"> {
  /** Render as a two-column grid on wider screens. */
  columns?: 1 | 2;
  items?: { key?: React.Key; term: React.ReactNode; description: React.ReactNode }[];
}

export const DescriptionList = React.forwardRef<HTMLDListElement, DescriptionListProps>(
  ({ className, columns = 1, items, children, ...props }, ref) => (
    <dl
      ref={ref}
      className={cn("grid gap-x-6 gap-y-3", columns === 2 && "sm:grid-cols-2", className)}
      {...props}
    >
      {items
        ? items.map((item) => (
            <DescriptionItem key={item.key ?? (typeof item.term === "string" ? item.term : undefined)} term={item.term}>
              {item.description}
            </DescriptionItem>
          ))
        : children}
    </dl>
  ),
);
DescriptionList.displayName = "DescriptionList";

export interface DescriptionItemProps extends React.ComponentPropsWithoutRef<"div"> {
  term: React.ReactNode;
}

export function DescriptionItem({ className, term, children, ...props }: DescriptionItemProps) {
  return (
    // `min-w-0` because a grid track's default `auto` minimum is the widest
    // unbreakable content — a value with no spaces in it would otherwise stretch
    // the track and push the whole list past the page. `break-words` then gives
    // that value somewhere to break.
    <div className={cn("flex min-w-0 flex-col gap-1 border-t border-border pt-2.5", className)} {...props}>
      <dt className="text-label break-words">{term}</dt>
      <dd className="break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}
