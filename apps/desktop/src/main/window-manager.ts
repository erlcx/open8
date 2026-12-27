import { join } from "node:path";
import {
  app,
  BaseWindow,
  BrowserWindow,
  Notification,
  WebContentsView,
  screen,
  shell as electronShell,
  type BrowserWindowConstructorOptions,
  type WebContents,
  type WebFrameMain
} from "electron";

import {
  IPC,
  PRODUCT_IDS,
  type ProductId,
  type ProductViewError,
  type RadioBridgeState,
  type RadioCommand
} from "../shared/contract";
import { APP_NAME } from "./app-metadata";
import { auth } from "./auth";
import { compactWindow } from "./compact-window";
import { PAGE_BACKGROUND, preloadDir, rendererDir } from "./paths";
import { partitionFor } from "./session";
import { isDev, servers, type Server } from "./servers";
import { radioState } from "./radio-state";
import { requestMicrophoneAccess } from "./media-access";
import { notify } from "./notifications";
import { settings, type WindowBounds } from "./settings-store";

// Starting guess only: the renderer measures the real bar and reports it (see
// `setBarHeight`). Keeping these in sync with the CSS by hand had already failed —
// the bar is 44px, the strip ~49px — leaving a transparent gap above the product.
const CHROME_BASE_HEIGHT = 44; // product switcher + window controls
const STATUS_STRIP_HEIGHT = 40; // shown while Radio is connected and out of sight

const DEFAULT_BOUNDS = { width: 1280, height: 820 };
/** Give up waiting for the chrome to paint and show the window anyway. */
const FIRST_PAINT_TIMEOUT_MS = 4_000;

/** Narrow enough for the CAD's patrol page beside the game. */
const MIN_SIZE = { minWidth: 480, minHeight: 600 };
/** Parts of the CAD's board that open in a window of their own, below the CAD's address. */
const CAD_WINDOWS_PATH = "/windows/";

/**
 * Owns the single BaseWindow and every WebContentsView inside it: the shell chrome
 * (our local renderer) plus one managed view per hosted product. All product views
 * share their community's session partition so a single login signs them all in. The Radio view is
 * created once and kept alive (hidden, un-throttled) whenever CMS/CAD are visible —
 * the one architectural rule: exactly one Radio renderer owns the voice connection.
 */
export class WindowManager {
  private window: BaseWindow | null = null;
  private chrome: WebContentsView | null = null;
  private measuredBarHeight: number | null = null;
  private products = new Map<ProductId, WebContentsView>();
  /** Parts of the CAD opened in windows of their own. */
  private cadWindows = new Set<BrowserWindow>();
  /** Panics already told about, so a reload of Radio doesn't repeat them. */
  private announcedPanics = new Set<string>();
  private active: ProductId = "cms";
  private loggedIn = false;
  /** What setLoggedIn last asked for — survives a window destroy for re-creation. */
  private desiredLoggedIn = false;
  private quitting = false;
  private overlayOpen = false;
  /** Product views that failed to load; the shell renders its own retry state. */
  private viewErrors = new Map<ProductId, string>();
  /** create() re-runs when the window is re-opened — never stack subscriptions. */
  private unsubscribeRadio: (() => void) | null = null;
  private shownOnce = false;
  private firstPaintTimer: ReturnType<typeof setTimeout> | null = null;
  private saveBoundsTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityListeners = new Set<() => void>();

  create(): void {
    const saved = settings().bounds();
    this.window = new BaseWindow({
      width: saved?.width ?? DEFAULT_BOUNDS.width,
      height: saved?.height ?? DEFAULT_BOUNDS.height,
      ...(saved && isReachable(saved) ? { x: saved.x, y: saved.y } : {}),
      ...MIN_SIZE,
      // Launch used to flash an empty dark 1280x820 rectangle for as long as the
      // chrome took to load. Stay hidden until the chrome has painted once.
      show: false,
      // macOS keeps its native traffic lights (top-left, inset into our titlebar);
      // Windows/Linux are frameless with the chrome's own controls.
      ...(process.platform === "darwin"
        ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 12, y: 14 } }
        : { frame: false }),
      backgroundColor: PAGE_BACKGROUND,
      title: APP_NAME,
      // Packaged Windows builds inherit build/icon.ico from the executable. Dev
      // runs electron.exe directly, so set that same generated icon explicitly.
      ...(process.platform === "win32" && !app.isPackaged
        ? { icon: join(app.getAppPath(), "build/icon.ico") }
        : {})
    });
    if (saved?.maximized) this.window.maximize();

    this.chrome = new WebContentsView({
      webPreferences: {
        preload: join(preloadDir, "chrome.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    // Transparent: the chrome only paints its bar; when an overlay (dropdown,
    // dialog) is open the view grows to full height and the products show through.
    this.chrome.setBackgroundColor("#00000000");
    this.window.contentView.addChildView(this.chrome);
    if (isDev) {
      void this.chrome.webContents.loadURL(process.env.ELECTRON_RENDERER_URL as string);
    } else {
      void this.chrome.webContents.loadFile(join(rendererDir, "index.html"));
    }

    // The chrome renderer is the app frame itself. A link inside it (the sign-in
    // page's Terms/Privacy/Cookies) must never replace it — that would leave the
    // window with no titlebar, no switcher and no way back.
    this.chrome.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: "deny" };
    });
    this.chrome.webContents.on("will-navigate", (event, url) => {
      event.preventDefault();
      openExternal(url);
    });

    this.chrome.webContents.on("did-finish-load", () => {
      // Some pages repaint the view backdrop on load — re-assert transparency.
      this.chrome?.setBackgroundColor("#00000000");
      // A reload (crash, HMR, devtools) throws away the renderer's overlay state
      // while `overlayOpen` lived on in main: the transparent chrome stayed grown to
      // full height over every product view and the whole window stopped responding
      // to clicks. The renderer is the authority, and it just forgot.
      this.overlayOpen = false;
      this.layout();
      this.revealWindow();
    });
    this.armFirstPaintTimeout();

    // The native close button (macOS traffic lights) never passes through the
    // chrome's IPC — intercept the intent here so close-to-tray works for every
    // close path, and clean up when the window really is destroyed.
    this.window.on("close", (event) => {
      if (this.quitting) return;
      this.rememberBounds();
      if (settings().get().closeToTray) {
        event.preventDefault();
        this.hideToTray();
      }
    });
    this.window.on("closed", () => {
      this.unsubscribeRadio?.();
      this.unsubscribeRadio = null;
      this.clearFirstPaintTimeout();
      this.window = null;
      this.chrome = null;
      this.closeExtraWindows();
      this.products.clear();
      this.viewErrors.clear();
      this.loggedIn = false;
      this.shownOnce = false;
      // The radio renderer died with the window — never show a stale "connected".
      radioState.reset();
    });

    this.window.on("resize", () => this.layout());
    this.window.on("resized", () => {
      this.layout();
      this.scheduleBoundsSave();
    });
    this.window.on("moved", () => this.scheduleBoundsSave());
    this.window.on("maximize", () => {
      this.sendWindowState();
      this.scheduleBoundsSave();
    });
    this.window.on("unmaximize", () => {
      this.sendWindowState();
      this.scheduleBoundsSave();
    });
    this.window.on("enter-full-screen", () => this.sendWindowState());
    this.window.on("leave-full-screen", () => this.sendWindowState());
    // Cheap moment to notice an expired session: the user just came back.
    this.window.on("focus", () => void auth.revalidate());
    this.layout();

    // Relay radio state to chrome + tray, drive notifications on transitions.
    this.unsubscribeRadio = radioState.subscribe((prev, next) => this.onRadioState(prev, next));
  }

  get baseWindow(): BaseWindow | null {
    return this.window;
  }

  get chromeWebContents(): WebContents | null {
    return this.chrome?.webContents ?? null;
  }

  /** Whether a message comes from the open community, not a page one of its views went on to. */
  isProductPage(frame: WebFrameMain | null): boolean {
    const server = servers().active();
    return Boolean(server && frame && isOurOrigin(server, frame.url));
  }

  private radioWebContents(): WebContents | null {
    return this.products.get("radio")?.webContents ?? null;
  }

  // --- first paint / geometry ---------------------------------------------

  private revealWindow(): void {
    if (this.shownOnce || !this.window || this.window.isDestroyed()) return;
    this.shownOnce = true;
    this.clearFirstPaintTimeout();
    this.window.show();
    this.emitVisibility();
  }

  private armFirstPaintTimeout(): void {
    this.clearFirstPaintTimeout();
    // If the chrome never finishes loading, an invisible window is worse than an
    // unstyled one — the app would look like it failed to launch at all.
    this.firstPaintTimer = setTimeout(() => this.revealWindow(), FIRST_PAINT_TIMEOUT_MS);
  }

  private clearFirstPaintTimeout(): void {
    if (!this.firstPaintTimer) return;
    clearTimeout(this.firstPaintTimer);
    this.firstPaintTimer = null;
  }

  private scheduleBoundsSave(): void {
    if (this.saveBoundsTimer) clearTimeout(this.saveBoundsTimer);
    this.saveBoundsTimer = setTimeout(() => this.rememberBounds(), 400);
    this.saveBoundsTimer.unref?.();
  }

  private rememberBounds(): void {
    if (this.saveBoundsTimer) {
      clearTimeout(this.saveBoundsTimer);
      this.saveBoundsTimer = null;
    }
    if (!this.window || this.window.isDestroyed()) return;
    const maximized = this.window.isMaximized();
    // Maximised/fullscreen geometry is not what the user wants restored inside the
    // frame — keep the last normal bounds and the maximised flag separately.
    const bounds = maximized || this.window.isFullScreen()
      ? settings().bounds()
      : this.window.getBounds();
    settings().saveBounds({
      x: bounds?.x,
      y: bounds?.y,
      width: bounds?.width ?? DEFAULT_BOUNDS.width,
      height: bounds?.height ?? DEFAULT_BOUNDS.height,
      maximized
    });
  }

  // --- login lifecycle ----------------------------------------------------

  /** After login: create + load all three product views (all share the session). */
  setLoggedIn(loggedIn: boolean): void {
    this.desiredLoggedIn = loggedIn;
    if (loggedIn === this.loggedIn) return;
    this.loggedIn = loggedIn;
    if (loggedIn) {
      // A packaged macOS build is denied the microphone unless it asks; Radio is
      // useless without it, so ask once the session exists rather than at the moment
      // someone joins a channel and hears nothing.
      void requestMicrophoneAccess();
      for (const id of PRODUCT_IDS) this.ensureProduct(id);
      this.setActiveProduct("cms");
      compactWindow.restore();
    } else {
      this.closeExtraWindows();
      for (const [, view] of this.products) {
        this.window?.contentView.removeChildView(view);
        view.webContents.close();
      }
      this.products.clear();
      this.viewErrors.clear();
      this.publishViewError();
      this.active = "cms";
      this.chrome?.webContents.send(IPC.productChanged, this.active);
      radioState.reset();
    }
    this.layout();
  }

  /** Nothing outlives the main window's views: they hold the session and the voice call. */
  private closeExtraWindows(): void {
    compactWindow.hide();
    for (const window of [...this.cadWindows]) window.destroy();
  }

  /** The open community. Product views only exist while one is open and signed in to. */
  private get server(): Server {
    const server = servers().active();
    if (!server) throw new Error("No community is open.");
    return server;
  }

  private ensureProduct(id: ProductId): WebContentsView {
    const existing = this.products.get(id);
    if (existing) return existing;
    const server = this.server;
    const view = new WebContentsView({
      webPreferences: {
        preload: join(preloadDir, "product.js"),
        partition: partitionFor(server),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // Keep the persistent Radio renderer running full-speed while hidden.
        backgroundThrottling: id !== "radio"
      }
    });
    // Until the hosted app paints, a view renders its default white — a flash of the
    // wrong colour on first open and on every product switch.
    view.setBackgroundColor(PAGE_BACKGROUND);
    this.window?.contentView.addChildView(view);
    // Keep the chrome view topmost (re-adding moves it to the end of the child
    // list) so its grown overlay state renders above the product views.
    if (this.chrome) this.window?.contentView.addChildView(this.chrome);
    // Product views can link to each other. Keep each product in its own managed
    // view so the chrome selection and persistent Radio view never drift
    // from the URL the user is actually seeing.
    view.webContents.on("will-navigate", (event, url) => {
      if (this.routeCrossProductNavigation(id, url)) {
        event.preventDefault();
        return;
      }
      if (isOurOrigin(server, url)) return;
      // The shell has no back button anywhere. Letting an external link navigate a
      // product view away stranded the user in a page they could not leave without
      // restarting the app — off-origin links belong in the browser.
      event.preventDefault();
      openExternal(url);
    });
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (id === "cad" && isCadWindow(server, url)) {
        return { action: "allow", overrideBrowserWindowOptions: this.cadWindowOptions(server) };
      }
      if (this.routeCrossProductNavigation(id, url)) return { action: "deny" };
      if (isOurOrigin(server, url)) {
        // Same-suite target that isn't another product: still not something to open
        // as an unmanaged, chrome-less, preload-less BrowserWindow.
        openExternal(url);
        return { action: "deny" };
      }
      openExternal(url);
      return { action: "deny" };
    });
    view.webContents.on("did-create-window", (window) => this.adoptCadWindow(server, window));
    view.webContents.on("did-navigate", () => {
      this.clearViewError(id);
      this.detectSessionLoss(id);
    });
    view.webContents.on("did-navigate-in-page", () => this.detectSessionLoss(id));
    view.webContents.on(
      "did-fail-load",
      (_event, errorCode, errorDescription, _validatedUrl, isMainFrame) => {
        // -3 is ERR_ABORTED: a superseded navigation, not a failure.
        if (!isMainFrame || errorCode === -3) return;
        this.setViewError(id, errorDescription || `Load failed (${errorCode}).`);
      }
    );
    view.webContents.on("render-process-gone", (_event, details) => {
      if (details.reason === "clean-exit") return;
      // The Radio renderer IS the voice connection. If it died, nothing is connected
      // — leaving the strip, the tray and an armed PTT key claiming otherwise.
      if (id === "radio") radioState.reset();
      this.setViewError(id, `The ${PRODUCT_TITLE[id]} view stopped responding.`);
    });
    void view.webContents.loadURL(server.productUrls[id]);
    view.setVisible(false);
    this.products.set(id, view);
    return view;
  }

  // --- the CAD's own windows ------------------------------------------------

  private cadWindowOptions(server: Server): BrowserWindowConstructorOptions {
    return {
      minWidth: 360,
      minHeight: 300,
      backgroundColor: PAGE_BACKGROUND,
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(preloadDir, "product.js"),
        partition: partitionFor(server),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    };
  }

  /** It stays on its part of the board. Every other address opens where it belongs. */
  private adoptCadWindow(server: Server, window: BrowserWindow): void {
    this.cadWindows.add(window);
    window.on("closed", () => this.cadWindows.delete(window));
    const elsewhere = (url: string) => {
      if (productFromUrl(server, url)) this.showProductPage(url);
      else openExternal(url);
    };
    window.webContents.setWindowOpenHandler(({ url }) => {
      elsewhere(url);
      return { action: "deny" };
    });
    window.webContents.on("will-navigate", (event, url) => {
      if (isCadWindow(server, url)) return;
      event.preventDefault();
      elsewhere(url);
    });
  }

  /** Open a page of the community in the main window. */
  private showProductPage(url: string): void {
    const target = this.loggedIn ? productFromUrl(this.server, url) : null;
    if (!target) return;
    void this.ensureProduct(target).webContents.loadURL(url);
    this.setActiveProduct(target);
    this.show();
  }

  // --- product switching --------------------------------------------------

  getActiveProduct(): ProductId {
    return this.active;
  }

  setActiveProduct(id: ProductId): void {
    const changed = this.active !== id;
    const hadStrip = this.hasStatusStrip();
    this.active = id;
    if (hadStrip !== this.hasStatusStrip()) this.measuredBarHeight = null;
    if (this.loggedIn) {
      for (const [pid, view] of this.products) view.setVisible(pid === id && !this.viewErrors.has(pid));
    }
    this.layout();
    this.publishViewError();
    if (changed) this.chrome?.webContents.send(IPC.productChanged, id);
  }

  /** Bring the window forward on Radio, for the small window and the tray. */
  showRadio(): void {
    this.show();
    if (this.loggedIn) this.setActiveProduct("radio");
  }

  /** The titlebar's wordmark: the CMS overview. */
  goHome(): void {
    if (!this.loggedIn) return;
    void this.ensureProduct("cms").webContents.loadURL(this.server.productUrls.cms);
    this.setActiveProduct("cms");
  }

  /** Open the CMS account page (the identity/account surface the web bars link to). */
  openAccountSettings(): void {
    if (!this.loggedIn) return;
    const view = this.ensureProduct("cms");
    void view.webContents.loadURL(`${this.server.productUrls.cms}/account`);
    this.setActiveProduct("cms");
  }

  /**
   * A product view sitting on a login page means the shared session is gone. Without
   * this the shell kept claiming to be signed in while the *web* login page rendered
   * inside a product tab — a second, non-functional sign-in screen inside the app.
   */
  private detectSessionLoss(id: ProductId): void {
    const url = this.products.get(id)?.webContents.getURL() ?? "";
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return;
    }
    if (`${target.origin}${target.pathname}`.startsWith(`${this.server.authUrl}/`)) {
      auth.sessionLost();
      return;
    }
    if (/\/login\/?$/.test(target.pathname)) void auth.revalidate();
  }

  private routeCrossProductNavigation(source: ProductId, url: string): boolean {
    const target = productFromUrl(this.server, url);
    if (!target || target === source) return false;

    const view = this.ensureProduct(target);
    void view.webContents.loadURL(url);
    this.setActiveProduct(target);
    return true;
  }

  // --- view failures ------------------------------------------------------

  private setViewError(id: ProductId, message: string): void {
    this.viewErrors.set(id, message);
    this.products.get(id)?.setVisible(false);
    this.publishViewError();
    this.layout();
  }

  private clearViewError(id: ProductId): void {
    if (!this.viewErrors.delete(id)) return;
    if (id === this.active && this.loggedIn) this.products.get(id)?.setVisible(true);
    this.publishViewError();
    this.layout();
  }

  getViewError(): ProductViewError | null {
    const message = this.viewErrors.get(this.active);
    return message ? { product: this.active, message } : null;
  }

  private publishViewError(): void {
    this.chrome?.webContents.send(IPC.viewErrorChanged, this.getViewError());
  }

  /** Retry the active product view after a load failure or a dead renderer. */
  reloadActiveView(): void {
    const id = this.active;
    const existing = this.products.get(id);
    if (!existing) {
      if (this.loggedIn) this.ensureProduct(id);
      return;
    }
    if (existing.webContents.isDestroyed() || existing.webContents.isCrashed()) {
      // A crashed renderer can't reload itself — rebuild the view from scratch.
      this.window?.contentView.removeChildView(existing);
      this.products.delete(id);
      this.ensureProduct(id);
      this.viewErrors.delete(id);
      this.setActiveProduct(id);
      this.publishViewError();
      return;
    }
    existing.webContents.reload();
  }

  // --- radio commands / ptt ----------------------------------------------

  sendRadioCommand(command: RadioCommand): void {
    this.radioWebContents()?.send(IPC.open8RadioCommand, command);
  }

  sendPtt(pressed: boolean): void {
    this.radioWebContents()?.send(IPC.open8Ptt, pressed);
  }

  /** The key push-to-talk listens for everywhere, or null while Radio's own is in charge. */
  sendPttKey(label: string | null): void {
    this.radioWebContents()?.send(IPC.open8PttActive, label);
  }

  sendCompactWindow(open: boolean): void {
    this.chrome?.webContents.send(IPC.compactChanged, open);
    this.radioWebContents()?.send(IPC.open8CompactChanged, open);
    // It may have been closed with its talk button still held down.
    if (!open) this.sendRadioCommand({ type: "talk", value: false });
  }

  // --- layout -------------------------------------------------------------

  /** Radio says all of this itself, bigger, while it's the one on screen. */
  private hasStatusStrip(): boolean {
    return radioState.get().connected && this.active !== "radio";
  }

  private barHeight(): number {
    if (!this.loggedIn) return this.window?.getContentBounds().height ?? 0;
    const base = CHROME_BASE_HEIGHT + (this.hasStatusStrip() ? STATUS_STRIP_HEIGHT : 0);
    if (this.measuredBarHeight === null) return base;
    // The measurement is one frame behind a connect/disconnect: the strip appears
    // in the renderer while main still holds the 44px bar-only height, so the strip
    // painted straight over the top of the product. Take the larger until the
    // renderer reports the new measurement.
    return Math.max(this.measuredBarHeight, base);
  }

  /**
   * The chrome renderer's measured bar height. It owns the CSS that decides it, so
   * this is the only value that can't drift; the constants above are just the first
   * frame's guess.
   */
  setBarHeight(height: unknown): void {
    if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) return;
    // Round up: a fractional height at non-integer DPI scaling would otherwise leave
    // a sub-pixel transparent seam.
    let next = Math.ceil(height);
    // A bar taller than half the window is a bad measurement (a mid-layout report,
    // a zoomed renderer); honouring it would push the product view off-screen.
    const contentHeight = this.window?.getContentBounds().height ?? 0;
    if (contentHeight > 0) next = Math.min(next, Math.floor(contentHeight / 2));
    if (next <= 0 || next === this.measuredBarHeight) return;
    this.measuredBarHeight = next;
    this.layout();
  }

  /** Grow the chrome view while a menu/dialog is open so it isn't clipped. */
  setOverlayOpen(open: boolean): void {
    if (open === this.overlayOpen) return;
    this.overlayOpen = open;
    this.layout();
  }

  private layout(): void {
    if (!this.window || !this.chrome) return;
    const { width, height } = this.window.getContentBounds();
    const barH = this.barHeight();
    // While an overlay (dropdown/dialog) is open the transparent chrome view grows
    // over everything; the product views KEEP their bar-offset bounds underneath —
    // resizing them to the leftover space would blank the visible page. The same
    // growth backs the shell's own error state, which replaces a failed view.
    const chromeH = this.overlayOpen || this.viewErrors.has(this.active) ? height : barH;
    this.chrome.setBounds({ x: 0, y: 0, width, height: chromeH });

    if (this.loggedIn) {
      const bounds = { x: 0, y: barH, width, height: Math.max(0, height - barH) };
      for (const [id, view] of this.products) {
        if (id === this.active) view.setBounds(bounds);
      }
    }
  }

  private sendWindowState(): void {
    this.chrome?.webContents.send(IPC.winStateChanged, this.windowState());
  }

  windowState(): { maximized: boolean } {
    return { maximized: this.window?.isMaximized() ?? false };
  }

  // --- radio state relay + notifications ----------------------------------

  private onRadioState(prev: RadioBridgeState, next: RadioBridgeState): void {
    // A connect/disconnect toggle changes the chrome height (status strip). The
    // measured height belongs to the old layout — drop it so the fallback covers
    // the frame before the renderer reports the new one.
    if (prev.connected !== next.connected) {
      this.measuredBarHeight = null;
      this.layout();
    }
    this.chrome?.webContents.send(IPC.radioChanged, next);

    for (const panic of next.panics) {
      if (this.announcedPanics.has(panic.id)) continue;
      this.announcedPanics.add(panic.id);
      if (panic.mine || panic.answeredBy) continue;
      notify({
        title: `Panic: ${panic.who}`,
        body: [panic.who === panic.name ? null : panic.name, panic.channelName ?? "Not on the radio"]
          .filter(Boolean)
          .join(", "),
        category: "radio"
      });
    }

    // Notifications on meaningful connection transitions (quiet by default), and
    // never for something the user is already watching happen on screen.
    const wasLive = prev.connectionState === "connected" || prev.connectionState === "transmitting";
    if (wasLive && next.connectionState === "reconnecting") {
      notify({ title: "Open8 Radio", body: "Reconnecting…", category: "radio" });
    } else if (prev.connectionState === "reconnecting" && next.connectionState === "connected") {
      notify({ title: "Open8 Radio", body: "Reconnected.", category: "radio" });
    } else if (prev.connected && !next.connected && !this.isForeground()) {
      notify({ title: "Open8 Radio", body: "Disconnected from voice.", category: "radio" });
    }
  }

  /** True when the user can see the window right now (so a toast would be noise). */
  isForeground(): boolean {
    return Boolean(this.window && !this.window.isDestroyed() && this.window.isVisible() && this.window.isFocused());
  }

  // --- window controls ----------------------------------------------------

  /** Mark that the app is really quitting, so the close guard lets it through. */
  setQuitting(): void {
    this.quitting = true;
    this.rememberBounds();
  }

  /** The chrome's own close button routes here (same policy as the native close). */
  requestClose(): void {
    this.rememberBounds();
    // "Keep Open8 running in the tray" now means exactly that. It used to apply only
    // while Radio happened to be connected, so on Windows the same X quit the app
    // outright while the setting read as on.
    if (settings().get().closeToTray) {
      this.hideToTray();
      return;
    }
    this.window?.close();
  }

  private hideToTray(): void {
    this.window?.hide();
    this.emitVisibility();
    const store = settings();
    if (!store.sawTrayExplainer()) {
      store.markTrayExplainerSeen();
      if (Notification.isSupported()) {
        new Notification({
          title: "Open8 is still running",
          body: "Radio stays connected in the background. Quit from the tray icon to exit."
        }).show();
      }
    }
  }

  /** Notified whenever the window is shown or hidden (the tray menu reflects it). */
  onVisibilityChange(listener: () => void): () => void {
    this.visibilityListeners.add(listener);
    return () => this.visibilityListeners.delete(listener);
  }

  private emitVisibility(): void {
    for (const listener of this.visibilityListeners) listener();
  }

  minimize(): void {
    this.window?.minimize();
  }

  toggleMaximize(): void {
    if (!this.window) return;
    if (this.window.isMaximized()) this.window.unmaximize();
    else this.window.maximize();
  }

  show(): void {
    // The window may have been destroyed (native close with close-to-tray off, app
    // kept alive by the dock) — re-create it instead of crashing.
    if (!this.window || this.window.isDestroyed()) {
      this.window = null;
      this.create();
      if (this.desiredLoggedIn) this.setLoggedIn(true);
    }
    this.shownOnce = true;
    this.clearFirstPaintTimeout();
    this.window?.show();
    this.window?.focus();
    this.emitVisibility();
  }

  /** Bring the window up and ask the chrome to open its settings dialog. */
  openSettings(): void {
    this.show();
    this.chrome?.webContents.send(IPC.settingsOpen);
  }

  hide(): void {
    this.window?.hide();
    this.emitVisibility();
  }

  isVisible(): boolean {
    return this.window?.isVisible() ?? false;
  }
}

export const windows = new WindowManager();

const PRODUCT_TITLE: Record<ProductId, string> = { cms: "CMS", cad: "CAD", radio: "Radio" };

function productFromUrl(server: Server, url: string): ProductId | null {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return null;
  }

  for (const id of PRODUCT_IDS) {
    const baseUrl = new URL(server.productUrls[id]);
    const basePath = baseUrl.pathname.replace(/\/$/, "");
    if (
      target.origin === baseUrl.origin &&
      (target.pathname === basePath || target.pathname.startsWith(`${basePath}/`))
    ) {
      return id;
    }
  }
  return null;
}

/** Part of the CAD's board by itself, the one kind of page that gets its own window. */
function isCadWindow(server: Server, url: string): boolean {
  if (!URL.canParse(url)) return false;
  const cad = new URL(server.productUrls.cad);
  const target = new URL(url);
  return (
    target.origin === cad.origin && target.pathname.startsWith(cad.pathname + CAD_WINDOWS_PATH)
  );
}

/** Whether a window here has a titlebar to grab: the display it was on may be gone. */
function isReachable({ x, y, width }: WindowBounds): boolean {
  if (x === undefined || y === undefined) return false;
  return screen.getAllDisplays().some(({ workArea: area }) => {
    const visible = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
    return visible > 100 && y >= area.y && y < area.y + area.height - CHROME_BASE_HEIGHT;
  });
}

/** Any page of the open community. */
function isOurOrigin(server: Server, url: string): boolean {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  return PRODUCT_IDS.some((id) => target.origin === new URL(server.productUrls[id]).origin);
}

/** Hand a URL to the system browser — only ever for schemes a browser will take. */
function openExternal(url: string): void {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:" && target.protocol !== "mailto:") {
    return;
  }
  void electronShell.openExternal(url);
}
