import { Notification } from "electron";

import type { NotifyRequest } from "../shared/contract";
import { settings } from "./settings-store";
import { windows } from "./window-manager";

/**
 * Native notifications, gated per-category by local settings (quiet-ish defaults).
 * A request whose category is toggled off is dropped silently.
 */
export function notify(request: NotifyRequest): void {
  const category = request.category ?? "radio";
  if (!settings().get().notifications[category]) return;
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: request.title, body: request.body ?? "" });
  // A notification about voice you can't act on is half a feature: clicking it
  // should land you in the app it is talking about.
  notification.on("click", () => windows.show());
  notification.show();
}
