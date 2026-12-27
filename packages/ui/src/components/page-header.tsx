import * as React from "react";

import { cn } from "../lib/utils";

export interface PageHeaderProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Optional breadcrumb/eyebrow rendered above the title. */
  eyebrow?: React.ReactNode;
  /** Right-aligned actions (buttons, menus). */
  actions?: React.ReactNode;
}

/**
 * A page's opening statement: a tracked micro-label, a large tight-tracked
 * title, and the hairline rule that separates it from the content below.
 *
 * This is the shape every screen in the suite opens with, and it is what
 * carries the editorial language into the products — the title is set large
 * and tracked in rather than boxed or coloured, so hierarchy comes from type.
 */
export function PageHeader({ className, title, description, eyebrow, actions, children, ...props }: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-5 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between sm:gap-8",
        className,
      )}
      {...props}
    >
      {/*
        Titles and descriptions are user data (a form name, a character name), so
        they have to survive a value with no spaces in it: `min-w-0` alone only
        lets the box shrink, and an unbroken run of characters has no break
        opportunity to take — it overruns the page. `break-words` gives it one.
      */}
      <div className="min-w-0">
        {eyebrow ? <div className="text-label mb-2.5 break-words">{eyebrow}</div> : null}
        {/* leading-[1.15] rather than leading-none: near-identical on the one line
            a title almost always is, but wrapped lines don't collide. */}
        <h1 className="text-3xl font-semibold leading-[1.15] tracking-heading break-words">{title}</h1>
        {description ? (
          <p className="mt-3 max-w-2xl break-words text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
        {children}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
