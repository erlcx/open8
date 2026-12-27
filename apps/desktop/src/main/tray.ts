import { app, dialog, Menu, nativeImage, Tray, type NativeImage } from "electron";

import type { AuthState, RadioBridgeState, RadioPanic, UpdateStatus } from "../shared/contract";
import { APP_NAME } from "./app-metadata";
import { compactWindow } from "./compact-window";
import { radioState } from "./radio-state";
import { resourcePath } from "./paths";
import { updater } from "./updater";
import { windows } from "./window-manager";

/**
 * The tray makes it always obvious when Radio is live and gives quick voice controls
 * without opening the window — including when the window IS the thing that is hidden,
 * which is why settings and the signed-in identity live here too.
 */
class TrayController {
  private tray: Tray | null = null;
  private icons: Record<"idle" | "live" | "muted", NativeImage> | null = null;
  private user: string | null = null;
  private update: UpdateStatus = { state: "idle" };

  init(): void {
    this.icons = {
      idle: this.icon("tray.png"),
      live: this.icon("tray-live.png"),
      muted: this.icon("tray-muted.png")
    };
    this.tray = new Tray(this.icons.idle);
    // Windows/Linux convention: left-click opens the app, right-click the menu.
    // On macOS a click opens the context menu itself — wiring show() there too
    // would pop the window on every menubar click.
    if (process.platform !== "darwin") {
      this.tray.on("click", () => windows.show());
    }
    this.rebuild();
    // Not for every key-up on the channel: replacing the menu closes it while it's open.
    let shown = "";
    radioState.subscribe((_prev, { people: _people, talk: _talk, ...rest }) => {
      const next = JSON.stringify(rest);
      if (next === shown) return;
      shown = next;
      this.rebuild();
    });
  }

  /** Re-render the menu (window shown/hidden changes the Open/Hide entry). */
  refresh(): void {
    this.rebuild();
  }

  /** The signed-in account, so the tray can say whose session is running. */
  setUser(state: AuthState): void {
    this.user = state.status === "logged-in" ? state.user.name : null;
    this.rebuild();
  }

  setUpdate(status: UpdateStatus): void {
    this.update = status;
    this.rebuild();
  }

  private icon(name: string): NativeImage {
    const image = nativeImage.createFromPath(resourcePath(name));
    // macOS renders template images as monochrome that adapt to the menubar theme,
    // so the state variants differ by SHAPE (a badge cut into the mark), not colour.
    if (process.platform === "darwin") image.setTemplateImage(true);
    return image;
  }

  private rebuild(): void {
    if (!this.tray || !this.icons) return;
    const state = radioState.get();
    this.tray.setImage(
      !state.connected ? this.icons.idle : state.muted || state.deafened ? this.icons.muted : this.icons.live
    );
    this.tray.setToolTip(tooltip(state));

    const readyVersion = this.update.state === "downloaded" ? this.update.version : null;
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(this.user ? [{ label: `Signed in as ${this.user}`, enabled: false }] : []),
        {
          label: windows.isVisible() ? `Hide ${APP_NAME}` : `Open ${APP_NAME}`,
          click: () => (windows.isVisible() ? windows.hide() : windows.show())
        },
        ...state.panics.map((panic) => ({
          label: panicLine(panic),
          // Answering from here says who has it; everyone else gets to see where it is.
          click: () =>
            panic.canAnswer
              ? windows.sendRadioCommand({ type: "answer-panic", id: panic.id })
              : windows.showRadio()
        })),
        { type: "separator" },
        { label: statusLine(state), enabled: false },
        {
          label: "Small window over the game",
          type: "checkbox",
          checked: compactWindow.isOpen(),
          enabled: this.user !== null,
          click: () => compactWindow.setOpen(!compactWindow.isOpen())
        },
        {
          label: "Mute microphone",
          type: "checkbox",
          checked: state.muted,
          // A listen-only member has no microphone to mute in the first place.
          enabled: state.connected && state.canSpeak,
          click: () => windows.sendRadioCommand({ type: "toggle-mute" })
        },
        {
          label: "Deafen",
          type: "checkbox",
          checked: state.deafened,
          enabled: state.connected,
          click: () => windows.sendRadioCommand({ type: "toggle-deafen" })
        },
        {
          label: "Disconnect Radio",
          enabled: state.connected,
          click: () => windows.sendRadioCommand({ type: "leave" })
        },
        { type: "separator" },
        // Hidden to the tray, this was the only surface left — and it had no way
        // into settings at all.
        { label: "Settings…", click: () => windows.openSettings() },
        ...(readyVersion
          ? [
              {
                label: `Restart to update to ${readyVersion}`,
                click: () => void updater.quitAndInstall()
              }
            ]
          : []),
        { label: `Version ${app.getVersion()}`, enabled: false },
        { type: "separator" },
        { label: `Quit ${APP_NAME}`, click: () => void this.quit() }
      ])
    );
  }

  /** Quitting from the tray tears down a live voice session — ask first. */
  private async quit(): Promise<void> {
    if (radioState.get().connected) {
      const result = await dialog.showMessageBox({
        type: "question",
        buttons: ["Quit & disconnect", "Stay"],
        defaultId: 1,
        cancelId: 1,
        title: "Leave voice?",
        message: "You're connected to Radio.",
        detail: `Quitting ${APP_NAME} disconnects you from the current channel.`
      });
      if (result.response !== 0) return;
    }
    app.quit();
  }
}

function statusLine(state: RadioBridgeState): string {
  if (!state.connected) return "Radio: not connected";
  return `${channelLabel(state)}: ${connectionLabel(state)}`;
}

function panicLine(panic: RadioPanic): string {
  if (panic.answeredBy) return `Panic: ${panic.who}. ${panic.answeredBy} has it`;
  return panic.canAnswer ? `Answer panic: ${panic.who}` : `Panic: ${panic.who}`;
}

/**
 * Everything worth checking without opening the window. The tooltip used to show
 * the channel only, while muted/deafened/transmitting/reconnecting all sat unused
 * in the same state object.
 */
function tooltip(state: RadioBridgeState): string {
  const panic = state.panics.find((entry) => entry.answeredBy === null);
  if (panic) return `Panic: ${panic.who}`;
  if (!state.connected) return APP_NAME;
  const flags: string[] = [];
  if (state.transmitting) flags.push("transmitting");
  if (state.muted) flags.push("muted");
  if (state.deafened) flags.push("deafened");
  const detail = flags.length ? `${connectionLabel(state)} · ${flags.join(", ")}` : connectionLabel(state);
  return `${APP_NAME}: ${channelLabel(state)}\n${detail}`;
}

function connectionLabel(state: RadioBridgeState): string {
  switch (state.connectionState) {
    case "connecting":
      return "Connecting…";
    case "reconnecting":
      return "Reconnecting…";
    case "transmitting":
      return "Transmitting";
    case "poor_connection":
      return "Poor connection";
    case "device_missing":
      return "No microphone";
    case "channel_locked":
      return "Channel locked";
    case "no_permission":
      return "No access";
    case "connected":
      return state.canSpeak ? "Connected" : "Listening only";
    default:
      return "Not connected";
  }
}

function channelLabel(state: RadioBridgeState): string {
  const parts = [state.channelName ?? "Radio"];
  return parts.join(" ");
}

export const tray = new TrayController();
