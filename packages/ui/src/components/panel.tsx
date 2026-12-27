import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

const panelVariants = cva(
  "flex min-h-0 flex-col overflow-hidden border bg-card text-card-foreground transition-colors",
  {
    variants: {
      /*
       * Visual treatment per workspace presentation. Only a panel that has
       * genuinely left the page — one the dispatcher is dragging around —
       * earns elevation; a docked panel is flat and separated by its hairline.
       */
      presentation: {
        docked: "border-border",
        floating: "border-border shadow-lg",
        focused: "border-info/50 shadow-lg",
      },
      active: {
        true: "border-info/60",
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
  /** Compact chrome reduces padding/height for docked panels. */
  compact?: boolean;
  /** Renders as a drag handle (grab cursor) for floating panels. */
  draggable?: boolean;
}

export const PanelHeader = React.forwardRef<HTMLDivElement, PanelHeaderProps>(
  ({ className, compact = false, draggable = false, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "flex shrink-0 items-center gap-2 border-b border-border bg-background/40",
        compact ? "h-8 px-2.5" : "h-10 px-3",
        draggable && "cursor-grab active:cursor-grabbing",
        className,
      )}
      {...props}
    />
  ),
);
PanelHeader.displayName = "PanelHeader";

export const PanelTitle = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { icon?: React.ReactNode }
>(({ className, icon, children, ...props }, ref) => (
  <div ref={ref} className={cn("flex min-w-0 items-center gap-2", className)} {...props}>
    {icon ? <span className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span> : null}
    <span className="truncate text-sm font-semibold tracking-snug">{children}</span>
  </div>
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
      className={cn("flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5", className)}
      {...props}
    />
  ),
);
PanelToolbar.displayName = "PanelToolbar";

export const PanelContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { padded?: boolean }
>(({ className, padded = true, ...props }, ref) => (
  <div ref={ref} className={cn("min-h-0 flex-1 overflow-auto scrollbar-thin", padded && "p-3", className)} {...props} />
));
PanelContent.displayName = "PanelContent";

export const PanelFooter = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex shrink-0 items-center gap-2 border-t border-border px-3 py-2", className)}
      {...props}
    />
  ),
);
PanelFooter.displayName = "PanelFooter";
