import { contextBridge, ipcRenderer } from "electron";

import type { NotifyRequest, RadioBridgeState, RadioCommand } from "../shared/contract";

/**
 * Channel names, inlined so this preload is a SINGLE self-contained file (sandboxed
 * preloads can't require sibling chunks). Must stay in sync with `IPC` in
 * ../shared/contract.ts — only these product-view channels are used here.
 */
const IPC = {
  open8Ptt: "open8:ptt",
  open8PttActive: "open8:ptt:active",
  open8ReportRadio: "open8:radio:report",
  open8RadioCommand: "open8:radio:command",
  open8Notify: "open8:notify"
} as const;

/**
 * The `window.open8` bridge injected into the HOSTED product views (CMS/CAD/Radio).
 * It is the desktop-optional contract the Radio web app already types in
 * `apps/radio/src/lib/desktop.ts`: the app detects it and adapts, but works
 * identically in a plain browser. contextIsolation is on and there is no Node here —
 * only these narrow, audited channels cross the bridge.
 */
const bridge = {
  isDesktop: true as const,
  platform: process.platform,

  /** main → renderer: global PTT key up/down (only the Radio app subscribes). */
  onPushToTalk(handler: (event: { pressed: boolean }) => void): () => void {
    const listener = (_e: unknown, pressed: boolean) => handler({ pressed });
    ipcRenderer.on(IPC.open8Ptt, listener);
    return () => ipcRenderer.removeListener(IPC.open8Ptt, listener);
  },

  /** main → renderer: whether the global key hook is listening right now. */
  onGlobalPttChange(handler: (active: boolean) => void): () => void {
    const listener = (_e: unknown, active: boolean) => handler(active);
    ipcRenderer.on(IPC.open8PttActive, listener);
    return () => ipcRenderer.removeListener(IPC.open8PttActive, listener);
  },

  /** renderer → main: the Radio app reports its voice state for the status strip/tray. */
  reportRadioState(state: RadioBridgeState): void {
    ipcRenderer.send(IPC.open8ReportRadio, state);
  },

  /** main → renderer: mute/deafen/leave commands from the strip or tray. */
  onRadioCommand(handler: (command: RadioCommand) => void): () => void {
    const listener = (_e: unknown, command: RadioCommand) => handler(command);
    ipcRenderer.on(IPC.open8RadioCommand, listener);
    return () => ipcRenderer.removeListener(IPC.open8RadioCommand, listener);
  },

  /** Post a native notification (category-gated + quiet by default in the shell). */
  notify(notification: NotifyRequest): void {
    ipcRenderer.send(IPC.open8Notify, notification);
  }
};

contextBridge.exposeInMainWorld("open8", bridge);
