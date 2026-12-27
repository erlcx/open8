import { contextBridge, ipcRenderer } from "electron";

import pkg from "../../package.json";
import {
  IPC,
  type AddServerResult,
  type AuthState,
  type DesktopSettings,
  type InputCaptureResult,
  type ProductId,
  type ProductViewError,
  type PttStatus,
  type RadioBridgeState,
  type RadioCommand,
  type ServersState,
  type ShellCommunity,
  type UpdateStatus
} from "../shared/contract";

/** Subscribe to a main→chrome push channel; returns an unsubscribe. */
function on<T>(channel: string, handler: (value: T) => void): () => void {
  const listener = (_e: unknown, value: T) => handler(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

/**
 * `window.shell` — the trusted bridge for our own shell chrome renderer (titlebar,
 * product switcher, radio status strip, local settings). Broader than `window.open8`
 * because the chrome is first-party, but still crosses only these explicit channels;
 * no Node is exposed to the renderer.
 */
const shell = {
  version: pkg.version,
  platform: process.platform,
  /**
   * Show the dev-only fake-login form. The dev server sets this variable for the app it
   * starts, so a built app never has the form.
   */
  devLoginEnabled: Boolean(process.env.ELECTRON_RENDERER_URL),

  /** Null when this account isn't a member, or the API couldn't be reached. */
  getCommunity: (): Promise<ShellCommunity | null> => ipcRenderer.invoke(IPC.communityGet),
  // saved communities
  getServers: (): Promise<ServersState> => ipcRenderer.invoke(IPC.serversGet),
  onServers: (handler: (state: ServersState) => void) => on(IPC.serversChanged, handler),
  addServer: (address: string): Promise<AddServerResult> =>
    ipcRenderer.invoke(IPC.serverAdd, address),
  /** Main asks first when either of these would cut off a voice call. */
  openServer: (url: string): void => ipcRenderer.send(IPC.serverOpen, url),
  removeServer: (url: string): void => ipcRenderer.send(IPC.serverRemove, url),

  /** Show the CMS overview. */
  goHome: (): void => ipcRenderer.send(IPC.homeGo),
  /** Open the CMS account page, the suite's account-settings surface. */
  openAccountSettings: (): void => ipcRenderer.send(IPC.accountOpen),

  /** The chrome view is titlebar-height; overlays (menus, dialogs) need it grown. */
  setOverlayOpen: (open: boolean): void => ipcRenderer.send(IPC.overlaySet, open),

  /**
   * Report the measured height of the chrome bar so the main process can sit the
   * product views flush beneath it. The bar's height is decided by CSS in this
   * process; main can only guess at it, and its guesses had already drifted.
   */
  reportBarHeight: (height: number): void => ipcRenderer.send(IPC.chromeBarHeight, height),

  // products
  getActiveProduct: (): Promise<ProductId> => ipcRenderer.invoke(IPC.productGet),
  setActiveProduct: (id: ProductId): void => ipcRenderer.send(IPC.productSet, id),
  onActiveProduct: (handler: (id: ProductId) => void) => on(IPC.productChanged, handler),
  /** A product view that failed to load / crashed — the shell owns the retry. */
  getViewError: (): Promise<ProductViewError | null> => ipcRenderer.invoke(IPC.viewErrorGet),
  onViewError: (handler: (error: ProductViewError | null) => void) =>
    on<ProductViewError | null>(IPC.viewErrorChanged, handler),
  reloadView: (): void => ipcRenderer.send(IPC.viewReload),

  // auth
  getAuthState: (): Promise<AuthState> => ipcRenderer.invoke(IPC.authGet),
  onAuthState: (handler: (state: AuthState) => void) => on(IPC.authChanged, handler),
  login: (): void => ipcRenderer.send(IPC.authLogin),
  devLogin: (id: string, username: string): Promise<void> =>
    ipcRenderer.invoke(IPC.authDevLogin, id, username),
  cancelLogin: (): void => ipcRenderer.send(IPC.authCancel),
  logout: (): Promise<void> => ipcRenderer.invoke(IPC.authLogout),
  /** Re-probe the session after "Can't reach Open8". */
  retryAuth: (): Promise<void> => ipcRenderer.invoke(IPC.authRetry),

  // radio strip
  getRadioState: (): Promise<RadioBridgeState> => ipcRenderer.invoke(IPC.radioGet),
  onRadioState: (handler: (state: RadioBridgeState) => void) => on(IPC.radioChanged, handler),
  radioCommand: (command: RadioCommand): void => ipcRenderer.send(IPC.radioCommand, command),

  /** The small radio window over the game. */
  getCompactWindow: (): Promise<boolean> => ipcRenderer.invoke(IPC.compactGet),
  setCompactWindow: (open: boolean): void => ipcRenderer.send(IPC.compactSet, open),
  onCompactWindow: (handler: (open: boolean) => void) => on(IPC.compactChanged, handler),

  // window controls
  minimize: (): void => ipcRenderer.send(IPC.winMinimize),
  maximizeToggle: (): void => ipcRenderer.send(IPC.winMaximizeToggle),
  close: (): void => ipcRenderer.send(IPC.winClose),
  getWindowState: (): Promise<{ maximized: boolean }> => ipcRenderer.invoke(IPC.winStateGet),
  onWindowState: (handler: (state: { maximized: boolean }) => void) =>
    on(IPC.winStateChanged, handler),

  // settings
  getSettings: (): Promise<DesktopSettings> => ipcRenderer.invoke(IPC.settingsGet),
  setSettings: (patch: Partial<DesktopSettings>): Promise<DesktopSettings> =>
    ipcRenderer.invoke(IPC.settingsSet, patch),
  onSettings: (handler: (settings: DesktopSettings) => void) => on(IPC.settingsChanged, handler),
  /** main → chrome: the tray/menu asking for the settings dialog. */
  onOpenSettings: (handler: () => void) => on<void>(IPC.settingsOpen, () => handler()),
  /** True until the first-run panel has been dismissed once on this machine. */
  needsFirstRun: (): Promise<boolean> => ipcRenderer.invoke(IPC.firstRunGet),
  ackFirstRun: (): void => ipcRenderer.send(IPC.firstRunAck),

  // PTT rebind + capability/permission status
  startInputCapture: (): Promise<InputCaptureResult> =>
    ipcRenderer.invoke(IPC.inputCaptureStart),
  cancelInputCapture: (): void => ipcRenderer.send(IPC.inputCaptureCancel),
  getPttStatus: (): Promise<PttStatus> => ipcRenderer.invoke(IPC.pttStatusGet),
  requestAccessibility: (): void => ipcRenderer.send(IPC.accessibilityRequest),
  onPttStatus: (handler: (status: PttStatus) => void) => on(IPC.pttStatusChanged, handler),

  // updates
  getUpdateStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke(IPC.updateGet),
  onUpdateStatus: (handler: (status: UpdateStatus) => void) => on(IPC.updateChanged, handler),
  checkForUpdates: (): void => ipcRenderer.send(IPC.updateCheck),
  quitAndInstall: (): void => ipcRenderer.send(IPC.updateInstall)
};

export type ShellBridge = typeof shell;

contextBridge.exposeInMainWorld("shell", shell);
