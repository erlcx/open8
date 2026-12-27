import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

export type StatusTone = "neutral" | "online" | "busy" | "away" | "offline" | "error";

const toneColor: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground",
  online: "bg-success",
  busy: "bg-destructive",
  away: "bg-warning",
  offline: "bg-muted-foreground/50",
  error: "bg-destructive",
};

const dotVariants = cva("inline-block shrink-0 rounded-full", {
  variants: {
    size: { sm: "size-1.5", md: "size-2", lg: "size-2.5" },
  },
  defaultVariants: { size: "md" },
});

export interface StatusDotProps
  extends React.ComponentPropsWithoutRef<"span">,
    VariantProps<typeof dotVariants> {
  tone?: StatusTone;
  /** Add a soft pulsing ring, e.g. for live/active states. */
  pulse?: boolean;
}

/** Small colored dot for inline status. */
export function StatusDot({ className, tone = "neutral", size, pulse, ...props }: StatusDotProps) {
  return (
    <span className={cn("relative inline-flex", className)} {...props}>
      {pulse ? (
        <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", toneColor[tone])} />
      ) : null}
      <span className={cn(dotVariants({ size }), toneColor[tone])} />
    </span>
  );
}

export interface StatusIndicatorProps extends React.ComponentPropsWithoutRef<"span"> {
  tone?: StatusTone;
  pulse?: boolean;
  label: string;
}

/** Dot + label, e.g. "● Online". */
export function StatusIndicator({ className, tone = "neutral", pulse, label, ...props }: StatusIndicatorProps) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", className)} {...props}>
      <StatusDot tone={tone} pulse={pulse} />
      {label}
    </span>
  );
}
