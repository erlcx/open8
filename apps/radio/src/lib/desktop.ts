import { useSyncExternalStore } from "react";

/**
 * The minimal `window.open8` bridge contract the desktop shell (Phase 4) exposes.
 * Radio is desktop-aware but never depends on it: every method is optional and the
 * app works identically in a plain browser. We type it in exactly one place here;
 * we do NOT build the bridge (that's Phase 4).
 */
/**
 * The Radio voice state projected to the desktop shell's status strip + tray. A
 * flattened, transport-safe view; the shell is a read-only projection of the single
 * Radio renderer that owns the connection.
 */
export interface RadioDesktopState {
  /** The 9-state RadioConnectionState string, or "disconnected". */
  connectionState: string;
  connected: boolean;
  channelId: string | null;
  channelName: string | null;
  /** Resolved "callsign name" identity, never a raw account id. */
  callsign: string | null;
  canSpeak: boolean;
  transmitting: boolean;
  muted: boolean;
  deafened: boolean;
}

/** Commands the shell/tray send back to this (the owning) Radio renderer. */
export type RadioDesktopCommand =
  | { type: "toggle-mute" }
  | { type: "toggle-deafen" }
  | { type: "set-muted"; value: boolean }
  | { type: "set-deafened"; value: boolean }
  | { type: "leave" };

export interface Open8Bridge {
  /** True when running inside the Open8 desktop shell. */
  readonly isDesktop: true;
  /** Shell app version, for diagnostics/copy. */
  readonly version?: string;
  /** Host platform (`process.platform`). */
  readonly platform?: string;
  /**
   * Subscribe to global push-to-talk key events delivered by the native keyboard
   * hook (works even when the app isn't focused, e.g. while Roblox is focused).
   * Returns an unsubscribe function.
   */
  onPushToTalk?(handler: (event: { pressed: boolean }) => void): () => void;
  /**
   * Hear whether that hook is listening right now. It isn't when it's turned off, can't
   * load, or lacks macOS Accessibility access. Returns an unsubscribe function.
   */
  onGlobalPttChange?(handler: (active: boolean) => void): () => void;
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
