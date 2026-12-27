import { resolve } from "node:path";
import { app, nativeImage, Notification } from "electron";

import {
  IPC,
  type AuthState,
  type DesktopSettings,
  type UpdateStatus
} from "../shared/contract";
import { APP_PROTOCOL, configureAppIdentity, configureApplicationMenu } from "./app-metadata";
import { auth } from "./auth";
import { refreshBranding } from "./communities";
import { compactWindow } from "./compact-window";
import { inputHook } from "./input-hook";
import { registerIpc } from "./ipc";
import { radioState } from "./radio-state";
import { servers } from "./servers";
import { settings } from "./settings-store";
import { tray } from "./tray";
import { updater } from "./updater";
import { windows } from "./window-manager";

// Keep the persistent Radio renderer running full-speed even when hidden/occluded.
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");

configureAppIdentity();

// Single-instance lock so the open8:// deep link reaches the running app instead of
// spawning a second one (Windows/Linux path); cold-start URLs are read from argv.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let pendingDeepLink: string | null = null;

  app.on("second-instance", (_event, argv) => {
    windows.show();
    const url = argv.find((arg) => arg.startsWith(`${APP_PROTOCOL}://`));
    if (url) void auth.handleDeepLink(url);
  });

  // macOS delivers deep links via open-url (may fire before `ready`).
  app.on("open-url", (event, url) => {
    event.preventDefault();
    if (app.isReady()) {
      // Finishing login in the browser has to hand the app back, exactly as the
      // Windows second-instance path does — otherwise the shell redeems the code
      // while still sitting behind the browser the user is looking at.
      windows.show();
      void auth.handleDeepLink(url);
    } else {
      pendingDeepLink = url;
    }
  });

  registerProtocolClient();

  app.whenReady().then(async () => {
    configureApplicationMenu({
      onOpenSettings: () => windows.openSettings(),
      onReloadView: () => windows.reloadActiveView()
    });
    // Dev runs show Electron's default dock icon unless we set ours (packaged
    // builds get the .icns from electron-builder).
    if (process.platform === "darwin" && !app.isPackaged) {
      app.dock?.setIcon(nativeImage.createFromPath(resolve(app.getAppPath(), "build/icon.png")));
    }
    registerIpc();
    windows.create();
    wireControllers();

    void refreshBranding();
    await auth.refresh();
    updater.init();

    // Cold-start deep link on Windows/Linux arrives in argv.
    const argvUrl = process.argv.find((arg) => arg.startsWith(`${APP_PROTOCOL}://`));
    if (pendingDeepLink) void auth.handleDeepLink(pendingDeepLink);
    else if (argvUrl) void auth.handleDeepLink(argvUrl);
  });

  app.on("before-quit", () => windows.setQuitting());
  app.on("activate", () => windows.show());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

/**
 * Register open8:// as this app's protocol handler. In dev on Windows the launcher
 * must be told the exact exec path + script arg so the OS re-invokes electron-vite's
 * entry; packaged builds register the installed binary (electron-builder also writes
 * the registry keys via the NSIS `protocols` config).
 */
function registerProtocolClient(): void {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(APP_PROTOCOL, process.execPath, [
      resolve(process.argv[1])
    ]);
  } else {
    app.setAsDefaultProtocolClient(APP_PROTOCOL);
  }
}

/** Cross-wire the controllers into the chrome/tray/radio/PTT surfaces. */
function wireControllers(): void {
  tray.init();
  // The tray menu shows Open/Hide and has to follow the window it controls.
  windows.onVisibilityChange(() => tray.refresh());

  // The hook forwards only the bound inputs, by what they do, to the Radio renderer.
  inputHook.setListener((action, pressed) => {
    if (action === "ptt") windows.sendPtt(pressed);
    else if (pressed) windows.sendRadioCommand({ type: "toggle-mute" });
  });

  inputHook.setActiveListener((active) =>
    windows.sendPttKey(active ? settings().get().pttInput.label : null)
  );

  compactWindow.subscribe((open) => {
    windows.sendCompactWindow(open);
    tray.refresh();
  });

  // Whether the native hook loaded at all, and (macOS) whether it is trusted —
  // both decide if the "Enable global push-to-talk" switch means anything.
  inputHook.setStatusListener((status) =>
    windows.chromeWebContents?.send(IPC.pttStatusChanged, status)
  );
  void inputHook.probe();

  auth.subscribe((state: AuthState) => {
    windows.chromeWebContents?.send(IPC.authChanged, state);
    windows.setLoggedIn(state.status === "logged-in");
    tray.setUser(state);
  });

  servers().subscribe((state) => windows.chromeWebContents?.send(IPC.serversChanged, state));

  settings().subscribe((next: DesktopSettings) => {
    windows.chromeWebContents?.send(IPC.settingsChanged, next);
    applyLoginItem(next);
    applyInputs(next);
  });

  updater.subscribe((status) => {
    windows.chromeWebContents?.send(IPC.updateChanged, status);
    tray.setUpdate(status);
    announceUpdate(status);
  });

  // Global keys are live only while on a channel and the setting is on. This
  // fires on every mute toggle, so it must NOT drag the OS login item with it —
  // writing a login-item entry on every voice state change is not a preference.
  radioState.subscribe(() => applyInputs(settings().get()));

  applyLoginItem(settings().get());
  applyInputs(settings().get());
}

function applyLoginItem(config: DesktopSettings): void {
  try {
    app.setLoginItemSettings({ openAtLogin: config.launchAtStartup });
  } catch {
    // Some sandboxed/dev environments deny login-item changes — non-fatal.
  }
}

function applyInputs(config: DesktopSettings): void {
  inputHook.setBindings({ ptt: config.pttInput, mute: config.muteInput });
  // Someone who only listens has nothing to press a key for.
  void inputHook.setEnabled(radioState.get().channelId !== null && config.pttEnabled);
}

let announcedUpdateVersion: string | null = null;

/**
 * A downloaded update used to be visible only to someone who opened Account →
 * Settings and scrolled. Say it once, natively, when it lands.
 */
function announceUpdate(status: UpdateStatus): void {
  if (status.state !== "downloaded") return;
  if (announcedUpdateVersion === status.version) return;
  announcedUpdateVersion = status.version;
  if (!Notification.isSupported()) return;
  const notification = new Notification({
    title: `Open8 ${status.version} is ready`,
    body: "Restart Open8 to finish updating."
  });
  notification.on("click", () => windows.openSettings());
  notification.show();
}
