import { useSyncExternalStore } from "react";

/**
 * Local, per-device Radio settings — audio devices, PTT key, tones, and volumes.
 * Persisted to `localStorage` (there is no server-side user-settings store in the
 * suite; local UI state is the convention). The desktop shell (Phase 4) will own an
 * equivalent store and feed these via the bridge, but Radio persists its own so it
 * works identically in a plain browser.
 */
export interface RadioSettings {
  /** Preferred microphone `deviceId` (empty = system default). */
  inputDeviceId: string;
  /** Preferred output/speaker `deviceId` (empty = system default). */
  outputDeviceId: string;
  /** What to hold to talk: a KeyboardEvent.code like "KeyV", or a button like "Mouse 4". */
  pttKey: string;
  /** What turns the microphone off and on, if they want one. */
  muteKey: string | null;
  /** Play subtle start/end tones when transmitting. */
  tonesEnabled: boolean;
  /** Master output volume, 0–1 (applied to every remote participant). */
  masterVolume: number;
  /** Per-participant volume multipliers, 0–1, keyed by membership id. */
  perUserVolume: Record<string, number>;
  /** How loud each channel they listen to is, 0–1, keyed by channel id. */
  channelVolume: Record<string, number>;
  /** Category ids the member has collapsed in the channel sidebar. */
  collapsedCategoryIds: string[];
  /** The channel to go back to the next time Radio opens. */
  lastChannelId: string | null;
  /** The channels to listen to beside it. */
  listenChannelIds: string[];
  /** They've read that push-to-talk needs the browser tab in front. */
  dismissedTabNotice: boolean;
}

const STORAGE_KEY = "open8.radio.settings.v1";

const DEFAULTS: RadioSettings = {
  inputDeviceId: "",
  outputDeviceId: "",
  pttKey: "Space",
  muteKey: null,
  tonesEnabled: true,
  masterVolume: 1,
  perUserVolume: {},
  channelVolume: {},
  collapsedCategoryIds: [],
  lastChannelId: null,
  listenChannelIds: [],
  dismissedTabNotice: false
};

function read(): RadioSettings {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<RadioSettings>;
    return { ...DEFAULTS, ...parsed };
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Storage full / disabled (private mode) — settings simply won't persist.
  }
}

export function getSettings(): RadioSettings {
  return current;
}

export function updateSettings(patch: Partial<RadioSettings>) {
  current = { ...current, ...patch };
  persist();
  emit();
}

export function setPerUserVolume(membershipId: string, volume: number) {
  updateSettings({
    perUserVolume: { ...current.perUserVolume, [membershipId]: clamp01(volume) }
  });
}

export function setChannelVolume(channelId: string, volume: number) {
  updateSettings({ channelVolume: { ...current.channelVolume, [channelId]: clamp01(volume) } });
}

/** Collapse or expand a sidebar category, remembered per device. */
export function toggleCategoryCollapsed(categoryId: string) {
  const collapsed = new Set(current.collapsedCategoryIds);
  if (collapsed.has(categoryId)) collapsed.delete(categoryId);
  else collapsed.add(categoryId);
  updateSettings({ collapsedCategoryIds: [...collapsed] });
}

export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reactive access to the persisted settings snapshot. */
export function useRadioSettings(): RadioSettings {
  return useSyncExternalStore(subscribe, getSettings, () => DEFAULTS);
}
