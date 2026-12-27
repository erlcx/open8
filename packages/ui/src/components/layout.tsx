import * as React from "react";

import { cn } from "../lib/utils";

/** Centered page container with responsive horizontal padding. */
export const Container = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8", className)} {...props} />
  ),
);
Container.displayName = "Container";

const gapClass = {
  none: "gap-0",
  xs: "gap-1",
  sm: "gap-2",
  md: "gap-4",
  lg: "gap-6",
  xl: "gap-8",
} as const;

type Gap = keyof typeof gapClass;

export interface StackProps extends React.ComponentPropsWithoutRef<"div"> {
  gap?: Gap;
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "between";
}

const alignClass = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
} as const;

const justifyClass = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  between: "justify-between",
} as const;

/** Vertical flex column. */
export const Stack = React.forwardRef<HTMLDivElement, StackProps>(
  ({ className, gap = "md", align, justify, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "flex flex-col",
        gapClass[gap],
        align && alignClass[align],
        justify && justifyClass[justify],
        className,
      )}
      {...props}
    />
  ),
);
Stack.displayName = "Stack";

/** Horizontal flex row that wraps by default. */
export const Inline = React.forwardRef<HTMLDivElement, StackProps & { wrap?: boolean }>(
  ({ className, gap = "sm", align = "center", justify, wrap = true, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "flex",
        wrap && "flex-wrap",
        gapClass[gap],
        alignClass[align],
        justify && justifyClass[justify],
        className,
      )}
      {...props}
    />
  ),
);
Inline.displayName = "Inline";

export interface GridProps extends React.ComponentPropsWithoutRef<"div"> {
  /** Minimum column width for an auto-fill responsive grid, e.g. "16rem". */
  minColumnWidth?: string;
  gap?: Gap;
  /**
   * Separate cells with a single hairline instead of a gap, so the row reads
   * as one ruled block rather than a scatter of floating tiles. Ignores `gap`.
   *
   * Cells paint `--background` by default. On a lighter surface, point them at
   * it so the rules stay the only visible seam:
   * `<Grid ruled className="[--ruled-cell:var(--card)]">`.
   */
  ruled?: boolean;
}

/** Responsive auto-fill grid for cards and tiles. */
export const Grid = React.forwardRef<HTMLDivElement, GridProps>(
  ({ className, minColumnWidth = "18rem", gap = "md", ruled = false, style, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(ruled ? "grid-ruled" : cn("grid", gapClass[gap]), className)}
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${minColumnWidth}, 100%), 1fr))`, ...style }}
      {...props}
    />
  ),
);
Grid.displayName = "Grid";

/** Thin divider line. */
export const Separator = React.forwardRef<
  HTMLHRElement,
  React.ComponentPropsWithoutRef<"hr"> & { orientation?: "horizontal" | "vertical" }
>(({ className, orientation = "horizontal", ...props }, ref) => (
  <hr
    ref={ref}
    aria-orientation={orientation}
    aria-hidden="true"
    className={cn("border-0 bg-border", orientation === "horizontal" ? "h-px w-full" : "h-full w-px", className)}
    {...props}
  />
));
Separator.displayName = "Separator";
