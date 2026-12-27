import * as React from "react";
import { Ban, Lock, ShieldAlert } from "lucide-react";

import { cn } from "../lib/utils";

interface PermissionPanelProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  icon: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  tone?: "muted" | "destructive";
}

function PermissionPanel({ className, icon, title, description, action, tone = "muted", ...props }: PermissionPanelProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 border px-6 py-10 text-center",
        tone === "destructive" ? "border-destructive/40 bg-destructive/5" : "border-border bg-muted/30",
        className,
      )}
      {...props}
    >
      <div className={cn("[&_svg]:size-7", tone === "destructive" ? "text-destructive" : "text-muted-foreground")}>
        {icon}
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        {description ? <p className="mx-auto max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export interface ForbiddenProps extends Omit<PermissionPanelProps, "icon" | "tone" | "title"> {
  title?: React.ReactNode;
  /** Optional human-readable name of the permission the user is missing. */
  requiredPermission?: string;
}

/** Real 403/forbidden state — use instead of silently hiding an action. */
export function Forbidden({
  title = "You don't have access",
  description,
  requiredPermission,
  ...props
}: ForbiddenProps) {
  return (
    <PermissionPanel
      icon={<Lock aria-hidden />}
      title={title}
      description={
        description ??
        (requiredPermission
          ? `This action requires the "${requiredPermission}" permission.`
          : "You don't have permission to view this. Contact a community owner or staff member if you think this is a mistake.")
      }
      {...props}
    />
  );
}

export type BlockedReason = "suspended" | "removed" | "banned";

export interface BlockedStateProps extends Omit<PermissionPanelProps, "icon" | "tone" | "title"> {
  reason: BlockedReason;
  title?: React.ReactNode;
}

const blockedCopy: Record<BlockedReason, { title: string; description: string }> = {
  suspended: {
    title: "Your membership is suspended",
    description: "Your access is paused. You cannot perform actions in this community until a staff member restores your membership.",
  },
  removed: {
    title: "You're no longer a member",
    description: "You have been removed from this community and no longer have access to its tools.",
  },
  banned: {
    title: "You are banned from this community",
    description: "Your access has been permanently revoked.",
  },
};

/** Account-level block (suspended / removed / banned member). */
export function BlockedState({ reason, title, description, ...props }: BlockedStateProps) {
  const copy = blockedCopy[reason];
  return (
    <PermissionPanel
      tone="destructive"
      icon={reason === "banned" ? <Ban aria-hidden /> : <ShieldAlert aria-hidden />}
      title={title ?? copy.title}
      description={description ?? copy.description}
      {...props}
    />
  );
}

export interface PermissionGateProps {
  /** Result of a real backend-aligned permission check. */
  allowed: boolean;
  children: React.ReactNode;
  /** Rendered when not allowed. Defaults to nothing (action hidden). */
  fallback?: React.ReactNode;
}

/**
 * Conditionally renders children based on a permission result. Pass a
 * `<Forbidden />` fallback when the blocked state should be visible rather
 * than hidden.
 */
export function PermissionGate({ allowed, children, fallback = null }: PermissionGateProps) {
  return <>{allowed ? children : fallback}</>;
}
