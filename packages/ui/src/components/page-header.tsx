import * as React from "react";

import { cn } from "../lib/utils";

export interface PageHeaderProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  title: React.ReactNode;
  /** How many things the page lists. */
  count?: number;
  /** Shown before the title: a crest, a person's picture, a plate. */
  icon?: React.ReactNode;
  /** Facts about this one thing. Not what the page is for: the title says that. */
  description?: React.ReactNode;
  /** The way back, on a page about one thing. */
  breadcrumb?: React.ReactNode;
  /** Search, filters and the main action, on the title's line. */
  actions?: React.ReactNode;
}

export function PageHeader({
  className,
  title,
  count,
  icon,
  description,
  breadcrumb,
  actions,
  ...props
}: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-2", className)} {...props}>
      {breadcrumb}
      <div className="flex min-h-9 flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          {icon}
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold leading-[30px]">
              {title}
              {count !== undefined ? (
                <span className="ml-3 font-sans text-base font-normal text-muted-foreground">
                  {count}
                </span>
              ) : null}
            </h1>
            {description ? (
              <div className="break-words text-sm text-muted-foreground">{description}</div>
            ) : null}
          </div>
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-3 max-sm:has-[[type=search]]:w-full">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}
