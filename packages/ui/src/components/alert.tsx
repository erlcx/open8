import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

import { cn } from "../lib/utils";

/*
 * A hairline block marked by a 2px rule down its leading edge. The colour lives
 * in that rule and the icon rather than in a tinted fill — a filled callout
 * shouts at the reader every time it appears, and these appear often.
 */
const alertVariants = cva(
  "flex gap-3 border border-border border-l-2 bg-card p-4 text-sm text-foreground [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        info: "border-l-info [&>svg]:text-info",
        success: "border-l-success [&>svg]:text-success",
        warning: "border-l-warning [&>svg]:text-warning",
        destructive: "border-l-destructive [&>svg]:text-destructive",
        neutral: "border-l-muted-foreground [&>svg]:text-muted-foreground",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

const defaultIcons = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  destructive: CircleAlert,
  neutral: Info,
} as const;

export interface AlertProps
  extends React.ComponentPropsWithoutRef<"div">,
    VariantProps<typeof alertVariants> {
  /** Set to false to hide the leading status icon, or pass a node to override. */
  icon?: React.ReactNode | false;
}

/** Inline status banner/callout. For transient feedback use a toast instead. */
export function Alert({ className, variant = "neutral", icon, children, ...props }: AlertProps) {
  const Icon = defaultIcons[variant ?? "neutral"];
  return (
    <div role="alert" className={cn(alertVariants({ variant }), className)} {...props}>
      {icon === false ? null : icon ?? <Icon aria-hidden />}
      <div className="flex-1 space-y-1">{children}</div>
    </div>
  );
}

export function AlertTitle({ className, ...props }: React.ComponentPropsWithoutRef<"p">) {
  return <p className={cn("font-semibold leading-tight", className)} {...props} />;
}

export function AlertDescription({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return <div className={cn("text-sm text-muted-foreground", className)} {...props} />;
}
