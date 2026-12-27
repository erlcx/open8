import { useEffect, useMemo, useState } from "react";
import { cn } from "@open8/ui";
import { callStatuses, type CadOptionColor, type CallStatus } from "@open8/types";

import { optionFill, useCallPriorities, useUnitStatuses } from "../../lib/cad-options";

/** A steadily-ticking "now" (ms epoch) so elapsed timers stay live without prop churn. */
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const HOUR = 3_600_000;

/** 0:42 · 12:05 · 3h 05m · 2d 4h */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}:${pad(seconds % 60)}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${pad(minutes % 60)}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/**
 * A live "time since" (call age, time in status). It counts every second for the first
 * hour and slows down once only minutes show. After `warnAfterMs` it turns amber.
 */
export function Elapsed({
  since,
  className,
  warnAfterMs
}: {
  since: string;
  className?: string;
  warnAfterMs?: number;
}) {
  const start = useMemo(() => new Date(since).getTime(), [since]);
  const [intervalMs, setIntervalMs] = useState(() => (Date.now() - start < HOUR ? 1_000 : 15_000));
  const elapsed = useNow(intervalMs) - start;

  useEffect(() => {
    setIntervalMs(elapsed < HOUR ? 1_000 : 15_000);
  }, [elapsed]);

  return (
    <span
      className={cn(
        "tabular-nums",
        className,
        warnAfterMs !== undefined && elapsed >= warnAfterMs && "text-warning"
      )}
    >
      {formatDuration(elapsed)}
    </span>
  );
}

/** Whether a unit's status is one the community marked red, such as Panic. */
export function useIsAlarm() {
  const statuses = useUnitStatuses();
  return (status: string) => statuses.get(status).color === "destructive";
}

/** A unit's status: a dot and the word, or a solid red block for an alarm. */
export function UnitStatus({
  status,
  name,
  className
}: {
  status: string;
  /** The unit's callsign, to read as one: "● S-635 En route". */
  name?: string;
  className?: string;
}) {
  const { label, color } = useUnitStatuses().get(status);
  if (color === "destructive") {
    return (
      <span
        className={cn(
          "inline-flex whitespace-nowrap rounded bg-destructive-solid px-1.5 text-sm font-bold text-destructive-foreground",
          className
        )}
      >
        {name ? <span className="text-callsign mr-1.5">{name}</span> : null}
        {label}
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", className)}>
      <span className={cn("size-2 shrink-0 rounded-full", optionFill[color])} aria-hidden />
      {name ? <span className="text-callsign">{name}</span> : null}
      {label}
    </span>
  );
}

const CALL_STATUS_LABELS: Record<CallStatus, string> = {
  pending: "Waiting",
  assigned: "Assigned",
  active: "Active",
  resolved: "Resolved",
  cancelled: "Cancelled"
};

/** Every call status, for the board's status filter. */
export const CALL_STATUSES: CallStatus[] = [...callStatuses];

export function callStatusLabel(status: CallStatus): string {
  return CALL_STATUS_LABELS[status];
}

const SQUARE: Record<CadOptionColor, string> = {
  destructive: "bg-destructive-solid text-destructive-foreground",
  warning: "bg-warning text-warning-foreground",
  info: "border border-info text-info",
  success: "border border-success text-success",
  primary: "border border-primary",
  neutral: "text-muted-foreground"
};

/**
 * A priority as its place in the community's list, most urgent first. The two urgent
 * colours are filled, so they are the first thing seen on a full board.
 */
export function PrioritySquare({ priority, className }: { priority: string; className?: string }) {
  const priorities = useCallPriorities();
  const { label, color, removed } = priorities.get(priority);
  return (
    <span
      title={`Priority: ${label}`}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded text-[13px] font-bold tabular-nums",
        SQUARE[color],
        className
      )}
    >
      <span aria-hidden>{removed ? "?" : priorities.position(priority) + 1}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Where a call is, as dispatch would read it out. */
export function placeLabel(place: { location: string | null; postal: string | null }): string {
  return [place.location, place.postal ? `postal ${place.postal}` : null].filter(Boolean).join(", ");
}
