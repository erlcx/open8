import type { RadioConnectionState } from "@open8/types";

export type StatusTone = "idle" | "pending" | "live" | "transmit" | "warn" | "error";

interface ConnectionStatus {
  label: string;
  tone: StatusTone;
  /** Worth interrupting for: anything other than being on, or off, as intended. */
  problem: boolean;
}

/** Presentation for each explicit connection state (never faked). */
export const CONNECTION_STATUS: Record<RadioConnectionState, ConnectionStatus> = {
  disconnected: { label: "Not connected", tone: "idle", problem: false },
  connecting: { label: "Connecting…", tone: "pending", problem: true },
  connected: { label: "Connected", tone: "live", problem: false },
  reconnecting: { label: "Reconnecting…", tone: "pending", problem: true },
  transmitting: { label: "On air", tone: "transmit", problem: false },
  no_permission: { label: "No access", tone: "error", problem: true },
  channel_locked: { label: "Channel locked", tone: "error", problem: true },
  device_missing: { label: "No microphone", tone: "warn", problem: true },
  poor_connection: { label: "Poor connection", tone: "warn", problem: true }
};

const TONE_DOT: Record<StatusTone, string> = {
  idle: "bg-muted-foreground/50",
  pending: "bg-warning animate-pulse",
  live: "bg-success",
  transmit: "bg-success",
  warn: "bg-warning",
  error: "bg-destructive"
};

export function statusDotClass(tone: StatusTone): string {
  return TONE_DOT[tone];
}
