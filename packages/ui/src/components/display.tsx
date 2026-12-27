import * as React from "react";

import { cn } from "../lib/utils";

/**
 * Editorial type primitives.
 *
 * These are the two devices the whole system's hierarchy rests on: type set
 * large and tracked in, and a hairline rule that separates one band of content
 * from the next. Between them they replace the boxes, tints, and shadows that
 * would otherwise be doing this job.
 */

export interface DisplayProps extends React.ComponentPropsWithoutRef<"h2"> {
  /**
   * Clamped size step. Every step ships its own leading and tracking — display
   * type set at the wrong leading stops reading as display type.
   */
  size?: "sm" | "md" | "lg" | "xl";
  /** Render as a different element (e.g. "h1" for a page's primary heading). */
  as?: "h1" | "h2" | "h3" | "p" | "div";
}

/** A display heading. Sizes clamp so they stay large without overflowing. */
export const Display = React.forwardRef<HTMLHeadingElement, DisplayProps>(
  ({ className, size = "lg", as: Comp = "h2", ...props }, ref) => (
    <Comp
      ref={ref}
      className={cn(
        {
          sm: "text-display-sm",
          md: "text-display-md",
          lg: "text-display-lg",
          xl: "text-display-xl",
        }[size],
        "font-semibold",
        className,
      )}
      {...props}
    />
  ),
);
Display.displayName = "Display";

export interface RuleProps extends React.ComponentPropsWithoutRef<"div"> {
  /** Optional micro-label sitting on the rule. */
  label?: React.ReactNode;
}

/**
 * A hairline band separator, optionally captioned. Use it to open a section
 * that isn't a whole page (which would use `PageHeader` instead).
 */
export function Rule({ className, label, children, ...props }: RuleProps) {
  return (
    <div className={cn("border-t border-border pt-5", className)} {...props}>
      {label ? <div className="text-label">{label}</div> : null}
      {children}
    </div>
  );
}
