import * as React from "react";

import { cn } from "../lib/utils";

/** Vertical activity feed for audit logs, member history, and call history. */
export const Timeline = React.forwardRef<HTMLOListElement, React.ComponentPropsWithoutRef<"ol">>(
  ({ className, ...props }, ref) => <ol ref={ref} className={cn("flex flex-col", className)} {...props} />,
);
Timeline.displayName = "Timeline";

const toneRing: Record<string, string> = {
  neutral: "bg-muted-foreground",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
  info: "bg-info",
};

export interface TimelineItemProps extends Omit<React.ComponentPropsWithoutRef<"li">, "title"> {
  tone?: keyof typeof toneRing;
  /** Custom marker (e.g. an icon) replacing the default dot. */
  marker?: React.ReactNode;
  time?: React.ReactNode;
  title?: React.ReactNode;
  /** Hide the connecting line — set on the last item. */
  last?: boolean;
}

export function TimelineItem({
  className,
  tone = "neutral",
  marker,
  time,
  title,
  last = false,
  children,
  ...props
}: TimelineItemProps) {
  return (
    <li className={cn("relative flex gap-3 pb-5 last:pb-0", className)} {...props}>
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ring-4 ring-background [&_svg]:size-3 [&_svg]:text-background",
            marker ? toneRing[tone] : "",
          )}
        >
          {marker ?? <span className={cn("size-2 rounded-full", toneRing[tone])} />}
        </span>
        {!last ? <span className="w-px flex-1 bg-border" /> : null}
      </div>
      <div className="min-w-0 flex-1 pb-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          {title ? <p className="text-sm font-medium leading-tight">{title}</p> : null}
          {time ? <span className="text-xs text-muted-foreground">{time}</span> : null}
        </div>
        {children ? <div className="mt-0.5 text-sm text-muted-foreground">{children}</div> : null}
      </div>
    </li>
  );
}
