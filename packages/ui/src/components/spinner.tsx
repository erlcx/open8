import * as React from "react";
import { Loader2 } from "lucide-react";

import { cn } from "../lib/utils";

const sizeClass = { sm: "size-4", md: "size-6", lg: "size-8" } as const;

export interface SpinnerProps extends React.ComponentPropsWithoutRef<"output"> {
  size?: keyof typeof sizeClass;
  label?: string;
}

export function Spinner({ className, size = "md", label = "Loading", ...props }: SpinnerProps) {
  return (
    <output aria-label={label} className={cn("inline-flex text-muted-foreground", className)} {...props}>
      <Loader2 className={cn("animate-spin", sizeClass[size])} aria-hidden />
      <span className="sr-only">{label}</span>
    </output>
  );
}
