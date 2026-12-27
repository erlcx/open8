import { join } from "node:path";
import { BrowserWindow, screen } from "electron";

import { IPC } from "../shared/contract";
import { PAGE_BACKGROUND, preloadDir, rendererDir } from "./paths";
import { radioState } from "./radio-state";
import { isDev } from "./servers";
import { settings } from "./settings-store";

const SIZE = { width: 300, height: 162 };
const MARGIN = 24;

/**
 * The small radio window that stays on top of the game. It only draws what the Radio view
 * reports and sends presses back to it, so there's still one voice connection. It never
 * takes the keyboard: the game keeps it, whatever is clicked here.
 */
class CompactWindow {
  private window: BrowserWindow | null = null;
  private listeners = new Set<(open: boolean) => void>();

  constructor() {
    radioState.subscribe((_prev, next) => this.window?.webContents.send(IPC.radioChanged, next));
  }

  isOpen(): boolean {
    return this.window !== null;
  }

  /** The member turned it on or off, which is remembered for the next start. */
  setOpen(open: boolean): void {
    settings().saveCompactWindow({ ...settings().compactWindow(), open });
    if (open) this.show();
    else this.hide();
  }

  /** Bring it back if it was open the last time Radio was here. */
  restore(): void {
    if (settings().compactWindow().open) this.show();
  }

  /** Take it away without forgetting that it was open: signed out, or no window behind it. */
  hide(): void {
    this.window?.destroy();
  }

  subscribe(listener: (open: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private show(): void {
    if (this.window) return;
    const window = new BrowserWindow({
      ...SIZE,
      ...this.position(),
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      // Without this macOS spends the first click on the window instead of the button.
      acceptFirstMouse: true,
      // A panel can be clicked without its app coming to the front.
      ...(process.platform === "darwin" ? { type: "panel" } : {}),
      show: false,
      backgroundColor: PAGE_BACKGROUND,
      title: "Open8 Radio",
      webPreferences: {
        preload: join(preloadDir, "compact.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // Its clock has to keep running while the game covers most of the screen.
        backgroundThrottling: false
      }
    });
    this.window = window;
    // Above borderless fullscreen games. Nothing gets above an exclusive one.
    window.setAlwaysOnTop(true, "screen-saver");
    if (process.platform === "darwin") {
      window.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true,
        skipTransformProcessType: true
      });
    }

    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    window.once("ready-to-show", () => window.showInactive());
    window.on("moved", () => {
      const [x, y] = window.getPosition();
      settings().saveCompactWindow({ open: true, x, y });
    });
    window.on("closed", () => {
      this.window = null;
      this.emit(false);
    });

    if (isDev) void window.loadURL(`${process.env.ELECTRON_RENDERER_URL}/compact.html`);
    else void window.loadFile(join(rendererDir, "compact.html"));
    this.emit(true);
  }

  /** Where it was left, or the bottom right corner if that screen is gone. */
  private position(): { x: number; y: number } {
    const { x, y } = settings().compactWindow();
    if (x !== undefined && y !== undefined) {
      const onScreen = screen.getAllDisplays().some(
        ({ workArea: area }) =>
          x + SIZE.width / 2 > area.x &&
          x + SIZE.width / 2 < area.x + area.width &&
          y >= area.y &&
          y < area.y + area.height - SIZE.height / 2
      );
      if (onScreen) return { x, y };
    }
    const { workArea: area } = screen.getPrimaryDisplay();
    return {
      x: area.x + area.width - SIZE.width - MARGIN,
      y: area.y + area.height - SIZE.height - MARGIN
    };
  }

  private emit(open: boolean): void {
    for (const listener of this.listeners) listener(open);
  }
}

export const compactWindow = new CompactWindow();
