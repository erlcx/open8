import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

import { cn } from "../lib/utils";

const alertVariants = cva(
  "flex gap-3 rounded-lg bg-secondary p-4 text-sm text-foreground [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        info: "[&>svg]:text-info",
        success: "[&>svg]:text-success",
        warning: "[&>svg]:text-warning",
        destructive: "[&>svg]:text-destructive",
        neutral: "[&>svg]:text-muted-foreground",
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
