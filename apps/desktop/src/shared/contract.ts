/**
 * The desktop shell's IPC + bridge contract. Shared by the main process, both
 * preload scripts and the shell renderer so every surface speaks the same shapes.
 * Nothing here imports Electron — it is plain data.
 */

import type { CommunityBranding } from "@open8/types";

/** The three hosted products the shell can show. */
export type ProductId = "cms" | "cad" | "radio";
export const PRODUCT_IDS: readonly ProductId[] = ["cms", "cad", "radio"];

/** The signed-in identity the chrome shows (mirrors the auth service's /session). */
export interface ShellUser {
  id: string;
  name: string;
  image: string | null;
  /** Roblox username from the linked account, shown as `@handle`. */
  username: string | null;
  email: string | null;
}

/**
 * Auth state the chrome projects (login button vs. products).
 *
 * `unreachable` is deliberately distinct from `logged-out`: a cold start with the
 * auth service down used to render the full sign-in screen, so the only offered
 * action was a browser login that could not possibly succeed.
 */
export type AuthState =
  | { status: "loading" }
  /** Nothing saved on this computer yet, so there's nowhere to sign in. */
  | { status: "no-community" }
  | { status: "logged-out"; error?: string }
  | { status: "unreachable" }
  | { status: "logging-in"; method: "roblox" | "developer" }
  | { status: "logged-in"; user: ShellUser };

/**
 * The single projection of the Radio renderer's voice state. The Radio product
 * view reports it (renderer → main); main relays it to the shell chrome + tray.
 * This is a flattened, transport-safe view of the radio app's VoiceSnapshot plus
 * the identity the strip needs.
 */
export interface RadioBridgeState {
  /** The 9-state RadioConnectionState string from @open8/types (or "disconnected"). */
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
  /** What Radio's talk area says right now. The shell shows it and never works it out. */
  talk: {
    state: "off" | "clear" | "talking" | "on-air" | "blocked";
    /** A callsign, or what's going on. */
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
  /** Everyone calling for help, on any channel. */
  panics: RadioPanic[];
}

/** Someone calling for help, with what this member may do about it. */
export interface RadioPanic {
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

export const IDLE_RADIO_STATE: RadioBridgeState = {
  connectionState: "disconnected",
  connected: false,
  channelId: null,
  channelName: null,
  canSpeak: false,
  transmitting: false,
  muted: false,
  deafened: false,
  people: 0,
  elsewhere: null,
  talk: {
    state: "off",
    title: "Not on a channel",
    detail: "Pick one in Radio.",
    elsewhere: null,
    since: null,
    hint: "",
    canTalk: false
  },
  panics: []
};

/** Commands the shell/tray send to the Radio renderer over the bridge. */
export type RadioCommand =
  | { type: "toggle-mute" }
  | { type: "toggle-deafen" }
  | { type: "set-muted"; value: boolean }
  | { type: "set-deafened"; value: boolean }
  | { type: "leave" }
  /** The small window's talk button was pressed or let go. */
  | { type: "talk"; value: boolean }
  | { type: "panic" }
  | { type: "answer-panic"; id: string }
  | { type: "clear-panic"; id: string };

/** A native notification request, category-gated by local settings. */
export interface NotifyRequest {
  title: string;
  body?: string;
  category?: NotificationCategory;
}
/**
 * Only radio transitions are produced today. A "staff actions" toggle used to sit
 * beside it in settings with nothing in CMS/CAD/Radio able to raise one — a switch
 * that controlled nothing.
 */
export type NotificationCategory = "radio";

/** Local, shell-owned settings (device/volume settings stay in the radio app). */
export interface DesktopSettings {
  /** Global push-to-talk on (only active while Radio is connected). */
  pttEnabled: boolean;
  /** What to hold to talk. */
  pttInput: InputBinding;
  /** What turns the microphone off and on, if they want one. */
  muteInput: InputBinding | null;
  /** Keep Open8 running in the tray when the window is closed. */
  closeToTray: boolean;
  /** Launch Open8 on OS login. */
  launchAtStartup: boolean;
  /** Per-category native notification toggles (quiet-ish defaults). */
  notifications: Record<NotificationCategory, boolean>;
}

/** A key or mouse button the shell watches for everywhere. */
export interface InputBinding {
  device: "key" | "mouse";
  /** uiohook's keycode or button number. */
  code: number;
  /** What it's called in settings and on the talk button. */
  label: string;
}

/** Everything that can be done with one. */
export type InputAction = "ptt" | "mute";

/**
 * The mouse buttons that can be bound, by uiohook's numbers. Left and right aren't: they
 * shoot, aim and click everything else.
 */
export const MOUSE_BUTTONS: Record<number, string> = {
  3: "Middle mouse",
  4: "Mouse 4",
  5: "Mouse 5"
};

export const DEFAULT_SETTINGS: Omit<DesktopSettings, "pttInput"> = {
  pttEnabled: true,
  muteInput: null,
  closeToTray: true,
  launchAtStartup: false,
  notifications: { radio: true }
};

/**
 * What push-to-talk starts out bound to. A right-hand modifier is the only safe default: it
 * is global, so a letter key would open the mic every time someone typed it in the CMS.
 * Windows and Linux get Right Ctrl; macOS gets Right Option, since Apple keyboards have no
 * right Ctrl. Labels match the names uiohook uses, so a rebind looks the same.
 */
export function defaultPttInput(platform: string): InputBinding {
  return platform === "darwin"
    ? { device: "key", code: 0x0e38, label: "AltRight" }
    : { device: "key", code: 0x0e1d, label: "CtrlRight" };
}

const MODIFIER_KEY = /^(Ctrl|Alt|Shift|Meta|Command|Option)(Left|Right)?$/;
const FUNCTION_KEY = /^F\d{1,2}$/;
const NUMPAD_KEY = /^Numpad/;
const NAVIGATION_KEYS = new Set([
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Insert",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Pause",
  "PrintScreen",
  "ScrollLock",
  "NumLock",
  "CapsLock"
]);

/**
 * True when a binding is a key people actually type with. The hook is global, so
 * binding `A` opens the microphone every time the user types an A anywhere on the
 * machine — settings warns rather than silently accepting it.
 */
export function isTypingKey(input: InputBinding | null): boolean {
  if (input?.device !== "key") return false;
  const { label } = input;
  if (MODIFIER_KEY.test(label)) return false;
  if (FUNCTION_KEY.test(label)) return false;
  if (NUMPAD_KEY.test(label)) return false;
  return !NAVIGATION_KEYS.has(label);
}

/** Push-to-talk capability + macOS permission state for the global input hook. */
export interface PttStatus {
  /** True on platforms that gate low-level hooks behind a permission (macOS). */
  accessibilityRequired: boolean;
  /** True when the app is trusted to receive global key events. */
  accessibilityTrusted: boolean;
  /** False when the native key-hook module could not load on this machine. */
  hookAvailable: boolean;
}

/** Result of waiting for one key or mouse button in settings. */
export type InputCaptureResult =
  | { status: "captured"; input: InputBinding }
  /** The right mouse button, which can't be bound. */
  | { status: "refused" }
  | { status: "cancelled" }
  | { status: "timeout" }
  /** The native key hook isn't available, so nothing can ever be captured. */
  | { status: "unavailable" };

/** Auto-update lifecycle, surfaced to the shell chrome. */
export type UpdateStatus =
  | { state: "idle" }
  | { state: "unavailable"; reason: string }
  | { state: "checking" }
  | { state: "available"; version: string }
  | { state: "downloading"; percent: number }
  | { state: "downloaded"; version: string }
  | { state: "error"; message: string };

/** A community saved on this computer. */
export interface SavedServer {
  /** The address of its Open8, without a path. */
  url: string;
  /** Null until the community is set up. The logo's address is complete here. */
  branding: CommunityBranding | null;
}

export interface ServersState {
  saved: SavedServer[];
  activeUrl: string | null;
}

export type AddServerResult = { ok: true } | { ok: false; error: string };

/** What this member can open in the community. */
export interface ShellCommunity {
  /** The shell leaves out the tab of a product the community has turned off. */
  cadEnabled: boolean;
  radioEnabled: boolean;
  /** The shell gates the CAD and Radio tabs on these. */
  canAccessCad: boolean;
  canAccessRadio: boolean;
}

/** A product view that failed to load — the shell renders its own retry state. */
export interface ProductViewError {
  product: ProductId;
  message: string;
}

/** IPC channel names — one place so main and preload never drift. */
export const IPC = {
  // shell chrome (renderer ↔ main), request/response via invoke
  productGet: "shell:product:get",
  productSet: "shell:product:set",
  productChanged: "shell:product:changed",
  authGet: "shell:auth:get",
  authChanged: "shell:auth:changed",
  authLogin: "shell:auth:login",
  authDevLogin: "shell:auth:dev-login",
  authLogout: "shell:auth:logout",
  authCancel: "shell:auth:cancel",
  authRetry: "shell:auth:retry",
  accountOpen: "shell:account:open",
  radioGet: "shell:radio:get",
  radioChanged: "shell:radio:changed",
  radioCommand: "shell:radio:command",
  /** Bring the window forward, on Radio. */
  radioOpen: "shell:radio:open",
  /** The small radio window over the game. */
  compactGet: "shell:compact:get",
  compactSet: "shell:compact:set",
  compactChanged: "shell:compact:changed",
  overlaySet: "shell:overlay:set",
  chromeBarHeight: "shell:chrome:bar-height",
  winMinimize: "shell:win:minimize",
  winMaximizeToggle: "shell:win:maximize-toggle",
  winClose: "shell:win:close",
  winStateChanged: "shell:win:state",
  winStateGet: "shell:win:state-get",
  settingsGet: "shell:settings:get",
  settingsSet: "shell:settings:set",
  settingsChanged: "shell:settings:changed",
  /** main → chrome: open the settings dialog (tray menu, native menu). */
  settingsOpen: "shell:settings:open",
  inputCaptureStart: "shell:input:capture-start",
  inputCaptureCancel: "shell:input:capture-cancel",
  pttStatusGet: "shell:ptt:status-get",
  pttStatusChanged: "shell:ptt:status-changed",
  accessibilityRequest: "shell:a11y:request",
  communityGet: "shell:community:get",
  serversGet: "shell:servers:get",
  serversChanged: "shell:servers:changed",
  serverAdd: "shell:servers:add",
  serverOpen: "shell:servers:open",
  serverRemove: "shell:servers:remove",
  /** Show the CMS overview. */
  homeGo: "shell:home:go",
  updateGet: "shell:update:get",
  updateChanged: "shell:update:changed",
  updateCheck: "shell:update:check",
  updateInstall: "shell:update:install",
  viewErrorGet: "shell:view:error-get",
  viewErrorChanged: "shell:view:error-changed",
  viewReload: "shell:view:reload",
  firstRunGet: "shell:first-run:get",
  firstRunAck: "shell:first-run:ack",

  // product views (window.open8 ↔ main)
  open8ReportRadio: "open8:radio:report",
  open8RadioCommand: "open8:radio:command", // main → radio renderer
  open8Ptt: "open8:ptt", // main → radio renderer
  open8PttActive: "open8:ptt:active", // main → radio renderer
  open8Notify: "open8:notify",
  open8CompactGet: "open8:compact:get",
  open8CompactSet: "open8:compact:set",
  open8CompactChanged: "open8:compact:changed" // main → radio renderer
} as const;
