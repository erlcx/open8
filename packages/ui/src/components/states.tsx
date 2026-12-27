import * as React from "react";
import { CircleAlert, RefreshCw } from "lucide-react";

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

function StateShell({ className, icon, title, description, action, children, ...props }: StateShellProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-4 px-6 py-10 text-center",
        className,
      )}
      {...props}
    >
      {icon ? <div className="text-muted-foreground [&_svg]:size-6">{icon}</div> : null}
      <div className="space-y-1">
        <p className="font-semibold">{title}</p>
        {description ? (
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action}
      {children}
    </div>
  );
}

export type EmptyStateProps = Omit<StateShellProps, "icon">;

/** Nothing here yet: say so in a line, and give the next step when there is one. */
export function EmptyState(props: EmptyStateProps) {
  return <StateShell {...props} />;
}

export interface LoadingStateProps extends React.ComponentPropsWithoutRef<"div"> {
  label?: string;
}

/** Centered spinner block for loading regions. */
export function LoadingState({ className, label = "Loading…", ...props }: LoadingStateProps) {
  return (
    <div
      className={cn("flex flex-col items-center justify-center gap-3 px-6 py-10 text-center", className)}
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
      className={className}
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
