import * as React from "react";
import {
  CircleDot,
  Clock,
  Link2,
  Loader2,
  Lock,
  TriangleAlert,
  WifiOff,
} from "lucide-react";

import { cn } from "../lib/utils";

export type PanelState =
  | "unsaved"
  | "loading"
  | "saving"
  | "error"
  | "locked"
  | "attached"
  | "live"
  | "stale"
  | "disconnected";

const config: Record<
  PanelState,
  { label: string; tone: string; icon: React.ComponentType<{ className?: string }>; spin?: boolean; dot?: boolean }
> = {
  unsaved: { label: "Unsaved", tone: "text-warning", icon: CircleDot, dot: true },
  loading: { label: "Loading", tone: "text-muted-foreground", icon: Loader2, spin: true },
  saving: { label: "Saving", tone: "text-muted-foreground", icon: Loader2, spin: true },
  error: { label: "Error", tone: "text-destructive", icon: TriangleAlert },
  locked: { label: "Locked", tone: "text-muted-foreground", icon: Lock },
  attached: { label: "Attached", tone: "text-muted-foreground", icon: Link2 },
  live: { label: "Live", tone: "text-success", icon: CircleDot, dot: true },
  stale: { label: "Stale", tone: "text-warning", icon: Clock },
  disconnected: { label: "Disconnected", tone: "text-destructive", icon: WifiOff },
};

export interface PanelStateIndicatorProps extends React.ComponentPropsWithoutRef<"span"> {
  state: PanelState;
  /** Hide the text label and show only the icon (compact chrome). */
  iconOnly?: boolean;
  label?: string;
}

/** Compact status indicator for panel chrome (unsaved, live, error, …). */
export function PanelStateIndicator({ state, iconOnly = false, label, className, ...props }: PanelStateIndicatorProps) {
  const { label: defaultLabel, tone, icon: Icon, spin, dot } = config[state];
  const text = label ?? defaultLabel;
  return (
    <span
      className={cn("inline-flex items-center gap-1 text-xs font-medium", tone, className)}
      title={iconOnly ? text : undefined}
      {...props}
    >
      {dot ? (
        <span className="relative flex size-2">
          {state === "live" ? (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />
          ) : null}
          <span className="inline-flex size-2 rounded-full bg-current" />
        </span>
      ) : (
        <Icon className={cn("size-3.5", spin && "animate-spin")} />
      )}
      {iconOnly ? <span className="sr-only">{text}</span> : text}
    </span>
  );
}
