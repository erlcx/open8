import { ipcMain } from "electron";

import {
  IPC,
  type DesktopSettings,
  type ProductId,
  type RadioBridgeState,
  type RadioCommand
} from "../shared/contract";
import { auth } from "./auth";
import { addCommunity, openCommunity, refreshBranding, removeCommunity } from "./communities";
import { fetchCommunity } from "./community";
import { compactWindow } from "./compact-window";
import { inputHook } from "./input-hook";
import { notify } from "./notifications";
import { radioState } from "./radio-state";
import { servers } from "./servers";
import { settings } from "./settings-store";
import { updater } from "./updater";
import { windows } from "./window-manager";

/** Register every IPC handler once, after `app` is ready. */
export function registerIpc(): void {
  // --- shell chrome: products ------------------------------------------
  ipcMain.handle(IPC.productGet, () => windows.getActiveProduct());
  ipcMain.on(IPC.productSet, (_e, id: ProductId) => windows.setActiveProduct(id));
  ipcMain.handle(IPC.viewErrorGet, () => windows.getViewError());
  ipcMain.on(IPC.viewReload, () => windows.reloadActiveView());

  // --- shell chrome: community -------------------------------------------
  ipcMain.handle(IPC.communityGet, () => {
    void refreshBranding();
    return fetchCommunity();
  });
  ipcMain.handle(IPC.serversGet, () => servers().state());
  ipcMain.handle(IPC.serverAdd, (_e, address: unknown) => addCommunity(String(address)));
  ipcMain.on(IPC.serverOpen, (_e, url: string) => void openCommunity(url));
  ipcMain.on(IPC.serverRemove, (_e, url: string) => void removeCommunity(url));
  ipcMain.on(IPC.homeGo, () => windows.goHome());
  ipcMain.on(IPC.accountOpen, () => windows.openAccountSettings());

  // --- shell chrome: auth ----------------------------------------------
  ipcMain.handle(IPC.authGet, () => auth.getState());
  ipcMain.on(IPC.authLogin, () => auth.login());
  ipcMain.handle(IPC.authDevLogin, (_event, id: unknown, username: unknown) => {
    if (typeof id !== "string" || typeof username !== "string") return;
    return auth.devLogin(id, username);
  });
  ipcMain.handle(IPC.authLogout, () => auth.logout());
  ipcMain.on(IPC.authCancel, () => auth.cancel());
  /** "Retry" on the can't-reach-Open8 screen: probe the session again. */
  ipcMain.handle(IPC.authRetry, () => auth.refresh());

  // --- shell chrome: radio strip ---------------------------------------
  ipcMain.handle(IPC.radioGet, () => radioState.get());
  ipcMain.on(IPC.radioOpen, () => windows.showRadio());
  ipcMain.handle(IPC.compactGet, () => compactWindow.isOpen());
  ipcMain.on(IPC.compactSet, (_e, open: unknown) => compactWindow.setOpen(open === true));
  ipcMain.on(IPC.radioCommand, (_e, command: RadioCommand) => windows.sendRadioCommand(command));

  ipcMain.on(IPC.overlaySet, (_e, open: boolean) => windows.setOverlayOpen(open === true));
  ipcMain.on(IPC.chromeBarHeight, (_e, height: unknown) => windows.setBarHeight(height));

  // --- shell chrome: window controls -----------------------------------
  ipcMain.on(IPC.winMinimize, () => windows.minimize());
  ipcMain.on(IPC.winMaximizeToggle, () => windows.toggleMaximize());
  ipcMain.on(IPC.winClose, () => windows.requestClose());
  ipcMain.handle(IPC.winStateGet, () => windows.windowState());

  // --- shell chrome: settings ------------------------------------------
  ipcMain.handle(IPC.settingsGet, () => settings().get());
  ipcMain.handle(IPC.settingsSet, (_e, patch: Partial<DesktopSettings>) =>
    settings().update(patch)
  );
  ipcMain.handle(IPC.firstRunGet, () => !settings().sawFirstRun());
  ipcMain.on(IPC.firstRunAck, () => settings().markFirstRunSeen());

  // --- shell chrome: PTT rebind + accessibility ------------------------
  ipcMain.handle(IPC.inputCaptureStart, () => inputHook.startCapture());
  ipcMain.on(IPC.inputCaptureCancel, () => inputHook.cancelCapture());
  ipcMain.handle(IPC.pttStatusGet, () => inputHook.status());
  ipcMain.on(IPC.accessibilityRequest, () => inputHook.requestAccessibility());

  // --- shell chrome: updates -------------------------------------------
  ipcMain.handle(IPC.updateGet, () => updater.getStatus());
  ipcMain.on(IPC.updateCheck, () => void updater.check());
  ipcMain.on(IPC.updateInstall, () => void updater.quitAndInstall());

  // --- product views (window.open8) -------------------------------------
  ipcMain.on(IPC.open8ReportRadio, (event, state: RadioBridgeState) => {
    if (windows.isProductPage(event.senderFrame)) radioState.set(state);
  });
  ipcMain.handle(IPC.open8CompactGet, () => compactWindow.isOpen());
  ipcMain.on(IPC.open8CompactSet, (event, open: unknown) => {
    if (windows.isProductPage(event.senderFrame)) compactWindow.setOpen(open === true);
  });
  ipcMain.on(IPC.open8Notify, (event, request) => {
    if (windows.isProductPage(event.senderFrame)) notify(request);
  });
}
