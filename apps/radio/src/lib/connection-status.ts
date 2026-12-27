import type { RadioConnectionState } from "@openten8/types";

export type StatusTone = "idle" | "pending" | "live" | "transmit" | "warn" | "error";

/** Presentation for each explicit connection state (label + tone; never faked). */
export const CONNECTION_STATUS: Record<RadioConnectionState, { label: string; tone: StatusTone }> = {
  disconnected: { label: "Not connected", tone: "idle" },
  connecting: { label: "Connecting…", tone: "pending" },
  connected: { label: "Connected", tone: "live" },
  reconnecting: { label: "Reconnecting…", tone: "pending" },
  transmitting: { label: "Transmitting", tone: "transmit" },
  no_permission: { label: "No access", tone: "error" },
  channel_locked: { label: "Channel locked", tone: "error" },
  device_missing: { label: "No microphone", tone: "warn" },
  poor_connection: { label: "Poor connection", tone: "warn" }
};

// Design tokens, not raw palette values — the rest of the suite reads status colour
// from `--success` / `--warning` / `--info`, and Radio was the one place drifting.
const TONE_DOT: Record<StatusTone, string> = {
  idle: "bg-muted-foreground/50",
  pending: "bg-warning animate-pulse",
  live: "bg-success",
  transmit: "bg-info",
  warn: "bg-warning",
  error: "bg-destructive"
};

export function statusDotClass(tone: StatusTone): string {
  return TONE_DOT[tone];
}
