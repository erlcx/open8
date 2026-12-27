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

/**
 * A KPI figure. The number is the element — set large, tracked in, and given
 * room — while the label recedes to a micro-caption above it.
 *
 * The tile is frameless on purpose: a row of stats is meant to sit inside a
 * `.grid-ruled` so the hairlines between cells do the separating. Wrap it in a
 * `Card` only when a single stat needs to stand alone.
 */
export const Stat = React.forwardRef<HTMLDivElement, StatProps>(
  ({ className, label, value, icon, hint, trend, ...props }, ref) => (
    <div ref={ref} className={cn("flex flex-col gap-3 p-5", className)} {...props}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-label">{label}</span>
        {icon ? <span className="text-muted-foreground [&_svg]:size-4">{icon}</span> : null}
      </div>
      <div className="flex items-baseline gap-2.5">
        <span className="text-3xl font-semibold leading-none tracking-heading tabular-nums">{value}</span>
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
