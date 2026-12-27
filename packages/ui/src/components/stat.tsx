import * as React from "react";
import { TrendingDown, TrendingUp } from "lucide-react";

import { cn } from "../lib/utils";

export interface StatProps extends React.ComponentPropsWithoutRef<"div"> {
  label: React.ReactNode;
  value: React.ReactNode;
  /** Small icon shown top-right (e.g. a lucide icon). */
  icon?: React.ReactNode;
  hint?: React.ReactNode;
  /** Optional trend chip; direction drives the arrow + color. */
  trend?: { value: React.ReactNode; direction: "up" | "down" | "flat" };
}

/** One figure and what it counts. Sits on a `Card`. */
export const Stat = React.forwardRef<HTMLDivElement, StatProps>(
  ({ className, label, value, icon, hint, trend, ...props }, ref) => (
    <div ref={ref} className={cn("flex flex-col gap-3 p-5", className)} {...props}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-label">{label}</span>
        {icon ? <span className="text-muted-foreground [&_svg]:size-4">{icon}</span> : null}
      </div>
      <div className="flex items-baseline gap-2.5">
        <span className="font-display text-2xl font-bold leading-none tabular-nums">{value}</span>
        {trend ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 text-xs font-semibold [&_svg]:size-3",
              trend.direction === "up" && "text-success",
              trend.direction === "down" && "text-destructive",
              trend.direction === "flat" && "text-muted-foreground",
            )}
          >
            {trend.direction === "up" ? <TrendingUp /> : trend.direction === "down" ? <TrendingDown /> : null}
            {trend.value}
          </span>
        ) : null}
      </div>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  ),
);
Stat.displayName = "Stat";
