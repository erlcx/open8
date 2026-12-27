import { join } from "node:path";
import { app } from "electron";

/**
 * Resolve a bundled resource (tray/app icons) in both dev and packaged builds.
 * Packaged: electron-builder copies `resources/` next to the app (process.resourcesPath).
 * Dev: it lives at the app root, two levels up from `out/main`.
 */
export function resourcePath(name: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, "resources", name)
    : join(__dirname, "../../resources", name);
}
