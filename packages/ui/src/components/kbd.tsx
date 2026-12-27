import * as React from "react";

import { cn } from "../lib/utils";

/** Renders a keyboard key hint, e.g. <Kbd>⌘</Kbd> <Kbd>K</Kbd>. */
export function Kbd({ className, ...props }: React.ComponentPropsWithoutRef<"kbd">) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-input px-1.5 text-xs font-semibold text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
