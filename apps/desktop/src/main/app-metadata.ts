import { join } from "node:path";
import { app, Menu } from "electron";

export const APP_ID = "openten8.desktop";
export const APP_NAME = "OpenTen8";
/** The link the browser opens after signing in; the auth service sends it there. */
export const APP_PROTOCOL = "openten8";
export const APP_DESCRIPTION = "Desktop shell for OpenTen8 CMS, CAD and Radio.";
export const APP_COPYRIGHT = "Copyright © OpenTen8";

export function configureAppIdentity(): void {
  app.setName(APP_NAME);

  if (process.platform === "win32") {
    app.setAppUserModelId(APP_ID);
  }

  if (process.platform === "linux") {
    app.setDesktopName(`${APP_NAME}.desktop`);
  }

  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: app.getVersion(),
    copyright: APP_COPYRIGHT,
    iconPath: join(app.getAppPath(), "build/icon.png"),
    version: APP_DESCRIPTION
  });
}

export interface ApplicationMenuActions {
  onOpenSettings: () => void;
  onReloadView: () => void;
}

/**
 * The macOS menu bar. Windows/Linux run a frameless window, which draws no menu
 * bar at all — the same actions (version, settings, reload the current view) live
 * in the chrome's account menu, which every platform can actually see.
 */
export function configureApplicationMenu(actions: ApplicationMenuActions): void {
  if (process.platform !== "darwin") return;

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: APP_NAME,
        submenu: [
          { role: "about" },
          { type: "separator" },
          { label: "Settings…", accelerator: "Command+,", click: () => actions.onOpenSettings() },
          { type: "separator" },
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" }
        ]
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" }
        ]
      },
      {
        label: "View",
        submenu: [
          {
            label: "Reload View",
            accelerator: "Command+R",
            click: () => actions.onReloadView()
          },
          { role: "toggleDevTools" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" }
        ]
      },
      {
        label: "Window",
        submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "front" }]
      }
    ])
  );
}
