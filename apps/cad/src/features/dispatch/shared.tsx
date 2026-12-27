import { useEffect, useMemo, useState } from "react";
import { Badge } from "@openten8/ui";
import { callStatuses, type CallStatus } from "@openten8/types";

import { useCallPriorities, useUnitStatuses } from "../../lib/cad-options";

/** A steadily-ticking "now" (ms epoch) so elapsed timers stay live without prop churn. */
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Compact duration label: 40s · 12m · 3h 5m. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}h ${rem}m` : `${hours}h`;
}

/**
 * A live-ticking "time since" label (e.g. call age, time-in-status).
 *
 * The tick rate follows the value: while it is still counting seconds it samples
 * every second (a call that just came in used to read "0s" for a full 15s), and
 * once it rolls over to minutes it drops back to a 15s tick so a long board of
 * timers isn't re-rendering every second.
 */
export function Elapsed({ since, className }: { since: string; className?: string }) {
  const start = useMemo(() => new Date(since).getTime(), [since]);
  const [intervalMs, setIntervalMs] = useState(() => (Date.now() - start < 60_000 ? 1_000 : 15_000));
  const now = useNow(intervalMs);
  const elapsed = now - start;

  useEffect(() => {
    const next = elapsed < 60_000 ? 1_000 : 15_000;
    setIntervalMs((current) => (current === next ? current : next));
  }, [elapsed]);

  return <span className={className}>{formatDuration(elapsed)}</span>;
}

/**
 * Shared dispatch presentation helpers — human labels and badge variants for unit
 * statuses, call statuses, and call priorities, used across the dispatch surfaces.
 */

type BadgeVariant = "neutral" | "primary" | "success" | "warning" | "destructive" | "info" | "outline";

export function UnitStatusBadge({ status }: { status: string }) {
  const { label, color } = useUnitStatuses().get(status);
  return (
    <Badge variant={color} className="whitespace-nowrap">
      {label}
    </Badge>
  );
}

const CALL_STATUS_LABELS: Record<CallStatus, string> = {
  pending: "Pending",
  assigned: "Assigned",
  active: "Active",
  resolved: "Resolved",
  cancelled: "Cancelled"
};

const CALL_STATUS_VARIANTS: Record<CallStatus, BadgeVariant> = {
  pending: "warning",
  assigned: "info",
  active: "primary",
  resolved: "success",
  cancelled: "neutral"
};

/** Every call status, for the board's status filter. */
export const CALL_STATUSES: CallStatus[] = [...callStatuses];

export function callStatusLabel(status: CallStatus): string {
  return CALL_STATUS_LABELS[status];
}

export function CallStatusBadge({ status }: { status: CallStatus }) {
  return <Badge variant={CALL_STATUS_VARIANTS[status]}>{CALL_STATUS_LABELS[status]}</Badge>;
}

/**
 * The one priority chip in the CAD. `code` renders the board's compact P1, P2…
 * form (tabular so a column of them lines up); the default renders the word.
 * The board used to paint its own raw-Tailwind chip while the detail header used
 * this badge, so the same priority had two colours.
 */
export function CallPriorityBadge({ priority, code = false }: { priority: string; code?: boolean }) {
  const priorities = useCallPriorities();
  const { label, color, removed } = priorities.get(priority);
  if (!code) return <Badge variant={color}>{label}</Badge>;
  return (
    <Badge variant={color} className="justify-center px-1.5 tabular-nums" title={label}>
      {removed ? "—" : `P${priorities.position(priority) + 1}`}
    </Badge>
  );
}
