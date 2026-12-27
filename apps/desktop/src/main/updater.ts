import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, dialog } from "electron";
import electronUpdater from "electron-updater";

import type { UpdateStatus } from "../shared/contract";
import { radioState } from "./radio-state";
import { windows } from "./window-manager";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

// electron-updater instantiates a platform updater (reading app.getVersion()) the first
// time `autoUpdater` is accessed — so resolve it lazily, only after `app` is ready.
function autoUpdater(): typeof electronUpdater.autoUpdater {
  return electronUpdater.autoUpdater;
}

/**
 * Auto-update via electron-updater, from the GitHub releases of the repository that
 * built the app. electron-builder writes that down in `app-update.yml`; a build made
 * anywhere else has no such file, so the updater stays dormant and says so.
 */
class UpdateController {
  private status: UpdateStatus = { state: "idle" };
  private listeners = new Set<(s: UpdateStatus) => void>();
  private wired = false;

  init(): void {
    if (!app.isPackaged) {
      this.set({ state: "unavailable", reason: "Updates only run in a packaged build." });
      return;
    }
    if (!existsSync(join(process.resourcesPath, "app-update.yml"))) {
      this.set({ state: "unavailable", reason: "This build doesn't update itself." });
      return;
    }
    this.wire();
    void this.check();
    // The shell lives in the tray for days at a time, so a startup-only check would
    // strand long-running sessions on an old build. Never let this timer be the
    // reason the process stays alive.
    const timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    timer.unref?.();
  }

  private wire() {
    if (this.wired) return;
    this.wired = true;
    autoUpdater().autoDownload = true;
    autoUpdater().on("checking-for-update", () => this.set({ state: "checking" }));
    autoUpdater().on("update-available", (info) =>
      this.set({ state: "available", version: info.version })
    );
    autoUpdater().on("update-not-available", () => this.set({ state: "idle" }));
    autoUpdater().on("download-progress", (progress) =>
      this.set({ state: "downloading", percent: Math.round(progress.percent) })
    );
    autoUpdater().on("update-downloaded", (info) =>
      this.set({ state: "downloaded", version: info.version })
    );
    autoUpdater().on("error", (err) =>
      this.set({ state: "error", message: err?.message ?? "Update failed." })
    );
  }

  private set(status: UpdateStatus) {
    this.status = status;
    for (const listener of this.listeners) listener(status);
  }

  getStatus(): UpdateStatus {
    return this.status;
  }

  subscribe(listener: (s: UpdateStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async check(): Promise<void> {
    if (!this.wired) return;
    try {
      await autoUpdater().checkForUpdates();
    } catch (err) {
      this.set({ state: "error", message: (err as Error)?.message ?? "Update check failed." });
    }
  }

  /**
   * Installing restarts the app, which kills a live voice session — the same thing
   * every other disconnect path in the shell asks about first.
   */
  async quitAndInstall(): Promise<void> {
    if (this.status.state !== "downloaded") return;
    if (radioState.get().connected) {
      const window = windows.baseWindow;
      const options = {
        type: "question" as const,
        buttons: ["Restart & update", "Not now"],
        defaultId: 1,
        cancelId: 1,
        title: "Leave voice?",
        message: "You're connected to Radio.",
        detail: "Installing the update restarts OpenTen8 and disconnects you from the current channel."
      };
      const result = window
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options);
      if (result.response !== 0) return;
    }
    autoUpdater().quitAndInstall();
  }
}

export const updater = new UpdateController();
