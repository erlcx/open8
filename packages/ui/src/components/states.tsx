import * as React from "react";
import { CircleAlert, Inbox, RefreshCw } from "lucide-react";

import { cn } from "../lib/utils";
import { Button } from "./button";
import { Spinner } from "./spinner";

interface StateShellProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Primary action node (e.g. a Button), rendered under the description. */
  action?: React.ReactNode;
}

/**
 * The shared frame for empty/error states. A solid hairline rather than a
 * dashed one: dashes read as an unfinished placeholder, and these states are
 * real answers — "there is nothing here" is information, not a gap.
 */
function StateShell({ className, icon, title, description, action, children, ...props }: StateShellProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-4 border border-border px-6 py-16 text-center",
        className,
      )}
      {...props}
    >
      {icon ? <div className="text-muted-foreground [&_svg]:size-7 [&_svg]:stroke-[1.25]">{icon}</div> : null}
      <div className="space-y-1.5">
        <p className="text-base font-semibold tracking-heading">{title}</p>
        {description ? (
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action}
      {children}
    </div>
  );
}

export interface EmptyStateProps extends Omit<StateShellProps, "icon"> {
  icon?: React.ReactNode;
}

/** Shown when a real API response returns no items. */
export function EmptyState({ icon, ...props }: EmptyStateProps) {
  return <StateShell icon={icon ?? <Inbox aria-hidden />} {...props} />;
}

export interface LoadingStateProps extends React.ComponentPropsWithoutRef<"div"> {
  label?: string;
}

/** Centered spinner block for loading regions. */
export function LoadingState({ className, label = "Loading…", ...props }: LoadingStateProps) {
  return (
    <div
      className={cn("flex flex-col items-center justify-center gap-3 px-6 py-16 text-center", className)}
      {...props}
    >
      <Spinner size="lg" label={label} />
      <p className="text-label">{label}</p>
    </div>
  );
}

export interface ErrorStateProps extends Omit<StateShellProps, "icon" | "action" | "title"> {
  icon?: React.ReactNode;
  title?: React.ReactNode;
  /** Shows a "Try again" button wired to this handler when provided. */
  onRetry?: () => void;
  retryLabel?: string;
}

/** Shown when a request fails. Surfaces the error instead of hiding it. */
export function ErrorState({
  icon,
  title = "Something went wrong",
  description,
  onRetry,
  retryLabel = "Try again",
  className,
  ...props
}: ErrorStateProps) {
  return (
    <StateShell
      icon={icon ?? <CircleAlert className="text-destructive" aria-hidden />}
      title={title}
      description={description}
      className={cn("border-destructive/40", className)}
      action={
        onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw aria-hidden />
            {retryLabel}
          </Button>
        ) : undefined
      }
      {...props}
    />
  );
}
