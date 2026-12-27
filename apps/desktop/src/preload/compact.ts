import { contextBridge, ipcRenderer } from "electron";

import type { RadioBridgeState, RadioCommand } from "../shared/contract";

/** Inlined for the same reason as in product.ts. Keep in step with ../shared/contract.ts. */
const IPC = {
  radioGet: "shell:radio:get",
  radioChanged: "shell:radio:changed",
  radioCommand: "shell:radio:command",
  compactSet: "shell:compact:set",
  radioOpen: "shell:radio:open"
} as const;

/** `window.compact`: what the small radio window may do, which is less than the shell. */
const compact = {
  getState: (): Promise<RadioBridgeState> => ipcRenderer.invoke(IPC.radioGet),
  onState(handler: (state: RadioBridgeState) => void): () => void {
    const listener = (_e: unknown, state: RadioBridgeState) => handler(state);
    ipcRenderer.on(IPC.radioChanged, listener);
    return () => ipcRenderer.removeListener(IPC.radioChanged, listener);
  },
  send: (command: RadioCommand): void => ipcRenderer.send(IPC.radioCommand, command),
  close: (): void => ipcRenderer.send(IPC.compactSet, false),
  /** Bring the main window forward, on Radio. */
  openRadio: (): void => ipcRenderer.send(IPC.radioOpen)
};

export type CompactBridge = typeof compact;

contextBridge.exposeInMainWorld("compact", compact);
