import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

const panelVariants = cva(
  "flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card text-card-foreground",
  {
    variants: {
      presentation: {
        docked: "border-transparent",
        floating: "border-border shadow-lg",
        focused: "border-ring shadow-lg",
      },
      active: {
        true: "border-ring",
        false: "",
      },
    },
    defaultVariants: { presentation: "docked", active: false },
  },
);

export interface PanelProps
  extends React.ComponentPropsWithoutRef<"section">,
    VariantProps<typeof panelVariants> {}

/** Workspace panel container (docked / floating / focused chrome). */
export const Panel = React.forwardRef<HTMLElement, PanelProps>(
  ({ className, presentation, active, ...props }, ref) => (
    <section ref={ref} data-active={active || undefined} className={cn(panelVariants({ presentation, active }), className)} {...props} />
  ),
);
Panel.displayName = "Panel";

export interface PanelHeaderProps extends React.ComponentPropsWithoutRef<"div"> {
  /** Renders as a drag handle (grab cursor) for floating panels. */
  draggable?: boolean;
}

export const PanelHeader = React.forwardRef<HTMLDivElement, PanelHeaderProps>(
  ({ className, draggable = false, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "flex h-11 shrink-0 items-center gap-2 pl-4 pr-2",
        draggable && "cursor-grab active:cursor-grabbing",
        className,
      )}
      {...props}
    />
  ),
);
PanelHeader.displayName = "PanelHeader";

export const PanelTitle = React.forwardRef<
  HTMLHeadingElement,
  React.ComponentPropsWithoutRef<"h2">
>(({ className, ...props }, ref) => (
  <h2 ref={ref} className={cn("min-w-0 truncate text-base font-bold", className)} {...props} />
));
PanelTitle.displayName = "PanelTitle";

/** Right-aligned area in the panel header for state indicators and controls. */
export function PanelHeaderActions({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return <div className={cn("ml-auto flex shrink-0 items-center gap-1.5", className)} {...props} />;
}

/** Secondary toolbar row under the header (filters, tabs, search). */
export const PanelToolbar = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex shrink-0 items-center gap-2 px-4 pb-2", className)}
      {...props}
    />
  ),
);
PanelToolbar.displayName = "PanelToolbar";

export const PanelContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { padded?: boolean }
>(({ className, padded = true, ...props }, ref) => (
  <div ref={ref} className={cn("min-h-0 flex-1 overflow-auto scrollbar-thin", padded && "px-4 pb-4", className)} {...props} />
));
PanelContent.displayName = "PanelContent";

export const PanelFooter = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex shrink-0 items-center gap-2 border-t border-border px-4 py-3", className)}
      {...props}
    />
  ),
);
PanelFooter.displayName = "PanelFooter";
