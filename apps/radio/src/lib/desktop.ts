import { useSyncExternalStore } from "react";

/**
 * The Radio voice state projected to the desktop shell's status strip + tray. A
 * flattened, transport-safe view; the shell is a read-only projection of the single
 * Radio renderer that owns the connection.
 */
export interface RadioDesktopState {
  /** The 9-state RadioConnectionState string, or "disconnected". */
  connectionState: string;
  /** On a channel, or listening to one. */
  connected: boolean;
  /** The channel they talk on. */
  channelId: string | null;
  channelName: string | null;
  canSpeak: boolean;
  transmitting: boolean;
  muted: boolean;
  deafened: boolean;
  /** How many people are on the channel. */
  people: number;
  /** What to say about the other channels they hear, if any. */
  elsewhere: { text: string; talking: boolean } | null;
  /** What the talk area says right now, for the small window that stays over the game. */
  talk: {
    state: "off" | "clear" | "talking" | "on-air" | "blocked";
    title: string;
    detail: string;
    /** The channel the talker is on, when it isn't the one this member talks on. */
    elsewhere: string | null;
    /** When the current talker, or this member, started (ms). */
    since: number | null;
    /** What the talk button says. */
    hint: string;
    canTalk: boolean;
  };
  panics: RadioDesktopPanic[];
}

/** Someone calling for help, with what this member may do about it. */
export interface RadioDesktopPanic {
  id: string;
  /** Callsign, or their name without one. */
  who: string;
  name: string;
  channelName: string | null;
  raisedAt: string;
  answeredBy: string | null;
  /** This member called it themselves. */
  mine: boolean;
  canAnswer: boolean;
  canClear: boolean;
}

/** Commands the shell/tray send back to this (the owning) Radio renderer. */
export type RadioDesktopCommand =
  | { type: "toggle-mute" }
  | { type: "toggle-deafen" }
  | { type: "set-muted"; value: boolean }
  | { type: "set-deafened"; value: boolean }
  | { type: "leave" }
  /** The talk button of the small window was pressed or let go. */
  | { type: "talk"; value: boolean }
  | { type: "panic" }
  | { type: "answer-panic"; id: string }
  | { type: "clear-panic"; id: string };

export interface Open8Bridge {
  /** True when running inside the Open8 desktop shell. */
  readonly isDesktop: true;
  /** Shell app version, for diagnostics/copy. */
  readonly version?: string;
  /** Host platform (`process.platform`). */
  readonly platform?: string;
  /**
   * Subscribe to global push-to-talk key events delivered by the native input
   * hook (works even when the app isn't focused, e.g. while Roblox is focused).
   * Returns an unsubscribe function.
   */
  onPushToTalk?(handler: (event: { pressed: boolean }) => void): () => void;
  /**
   * Hear which key or mouse button that hook is listening for, or null while it isn't: when it's turned
   * off, can't load, or lacks macOS Accessibility access. Returns an unsubscribe function.
   */
  onGlobalPttChange?(handler: (key: string | null) => void): () => void;
  /**
   * Report this renderer's voice state to the shell (status strip + tray). Only the
   * one persistent Radio renderer calls this; safe no-op in a plain browser.
   */
  reportRadioState?(state: RadioDesktopState): void;
  /**
   * Subscribe to voice commands from the shell strip/tray (mute/deafen/leave).
   * Returns an unsubscribe function.
   */
  onRadioCommand?(handler: (command: RadioDesktopCommand) => void): () => void;
  /** Show or hide the small radio window that stays on top of the game. */
  setCompactWindow?(open: boolean): void;
  /** Hear whether it's open, now and whenever that changes. Returns an unsubscribe function. */
  onCompactWindowChange?(handler: (open: boolean) => void): () => void;
  /** Post a native notification (quiet by default; the shell decides delivery). */
  notify?(notification: { title: string; body?: string }): void;
}

declare global {
  interface Window {
    open8?: Open8Bridge;
  }
}

export function getDesktopBridge(): Open8Bridge | null {
  return typeof window !== "undefined" && window.open8?.isDesktop ? window.open8 : null;
}

/** Reactive `window.open8` presence. Stable across renders; never changes at runtime. */
export function useDesktopBridge(): Open8Bridge | null {
  return useSyncExternalStore(
    // The bridge is injected before the app boots and never removed, so no store churn.
    () => () => {},
    getDesktopBridge,
    () => null
  );
}
