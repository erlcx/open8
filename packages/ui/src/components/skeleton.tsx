import * as React from "react";

import { cn } from "../lib/utils";

export function Skeleton({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return <div className={cn("animate-pulse rounded bg-muted", className)} aria-hidden {...props} />;
}
