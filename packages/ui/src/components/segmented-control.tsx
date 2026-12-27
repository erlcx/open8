import * as React from "react";
import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";

import { cn } from "../lib/utils";

/**
 * Single-select segmented control built on a Radix toggle group. Provide
 * `<SegmentedControlItem>` children with a `value`.
 *
 * Segments are divided by the hairline itself rather than by gaps, so the
 * control reads as one ruled strip and the selected segment is the lit one —
 * not a raised chip floating in a trough.
 */
export const SegmentedControl = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Root>,
  Omit<ToggleGroupPrimitive.ToggleGroupSingleProps, "type">
>(({ className, ...props }, ref) => (
  <ToggleGroupPrimitive.Root
    ref={ref}
    type="single"
    className={cn("inline-flex items-center divide-x divide-border border border-border", className)}
    {...props}
  />
));
SegmentedControl.displayName = "SegmentedControl";

export const SegmentedControlItem = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Item>
>(({ className, ...props }, ref) => (
  <ToggleGroupPrimitive.Item
    ref={ref}
    className={cn(
      "inline-flex h-8 items-center justify-center gap-1.5 px-3.5 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
      className,
    )}
    {...props}
  />
));
SegmentedControlItem.displayName = "SegmentedControlItem";
