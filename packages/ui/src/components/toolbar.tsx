import * as React from "react";
import * as ToolbarPrimitive from "@radix-ui/react-toolbar";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

/**
 * Horizontal toolbar with roving focus, used for the CAD layout bar, panel
 * toolbars, and layout-editing controls.
 */
export const Toolbar = React.forwardRef<
  React.ElementRef<typeof ToolbarPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ToolbarPrimitive.Root>
>(({ className, ...props }, ref) => (
  <ToolbarPrimitive.Root
    ref={ref}
    className={cn("flex items-center gap-1 border border-border bg-card p-1", className)}
    {...props}
  />
));
Toolbar.displayName = "Toolbar";

const toolbarButtonVariants = cva(
  "inline-flex h-8 items-center justify-center gap-1.5 px-2.5 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      iconOnly: { true: "w-8 px-0", false: "" },
    },
    defaultVariants: { iconOnly: false },
  },
);

export const ToolbarButton = React.forwardRef<
  React.ElementRef<typeof ToolbarPrimitive.Button>,
  React.ComponentPropsWithoutRef<typeof ToolbarPrimitive.Button> & VariantProps<typeof toolbarButtonVariants>
>(({ className, iconOnly, ...props }, ref) => (
  <ToolbarPrimitive.Button ref={ref} className={cn(toolbarButtonVariants({ iconOnly }), className)} {...props} />
));
ToolbarButton.displayName = "ToolbarButton";

export const ToolbarSeparator = React.forwardRef<
  React.ElementRef<typeof ToolbarPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof ToolbarPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <ToolbarPrimitive.Separator ref={ref} className={cn("mx-1 h-5 w-px bg-border", className)} {...props} />
));
ToolbarSeparator.displayName = "ToolbarSeparator";

export const ToolbarToggleGroup = ToolbarPrimitive.ToggleGroup;

export const ToolbarToggleItem = React.forwardRef<
  React.ElementRef<typeof ToolbarPrimitive.ToggleItem>,
  React.ComponentPropsWithoutRef<typeof ToolbarPrimitive.ToggleItem> & VariantProps<typeof toolbarButtonVariants>
>(({ className, iconOnly, ...props }, ref) => (
  <ToolbarPrimitive.ToggleItem ref={ref} className={cn(toolbarButtonVariants({ iconOnly }), className)} {...props} />
));
ToolbarToggleItem.displayName = "ToolbarToggleItem";

/** Pushes following toolbar items to the right edge. */
export function ToolbarSpacer() {
  return <div className="flex-1" />;
}
