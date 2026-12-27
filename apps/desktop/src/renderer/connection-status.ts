import type { StatusTone } from "@openten8/ui";

/**
 * Presentation for the 9 radio connection states. The strip used to collapse all of
 * them into connected/not, so "Reconnecting…", "Poor connection", "No microphone",
 * "Channel locked" and "No access" never reached the shell at all.
 *
 * Mirrors apps/radio/src/lib/connection-status.ts, mapped onto the design system's
 * StatusDot tones (the radio app owns its own tone scale and its file isn't shared).
 */
export interface ConnectionPresentation {
  label: string;
  tone: StatusTone;
  pulse?: boolean;
}

const CONNECTION_STATUS: Record<string, ConnectionPresentation> = {
  disconnected: { label: "Not connected", tone: "offline" },
  connecting: { label: "Connecting…", tone: "away", pulse: true },
  connected: { label: "Connected", tone: "online" },
  reconnecting: { label: "Reconnecting…", tone: "away", pulse: true },
  transmitting: { label: "Transmitting", tone: "online", pulse: true },
  no_permission: { label: "No access", tone: "error" },
  channel_locked: { label: "Channel locked", tone: "error" },
  device_missing: { label: "No microphone", tone: "away" },
  poor_connection: { label: "Poor connection", tone: "away" }
};

export function connectionPresentation(state: string): ConnectionPresentation {
  return CONNECTION_STATUS[state] ?? { label: "Not connected", tone: "offline" };
}
