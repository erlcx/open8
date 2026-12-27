import { systemPreferences } from "electron";

import type { KeyCaptureResult, PttStatus } from "../shared/contract";

/**
 * Global push-to-talk via a low-level keyboard hook (uiohook-napi). The hook reads
 * key-down AND key-up (Electron's globalShortcut has no key-up) and — this is the
 * whole safety story — matches ONLY the single configured keycode, forwarding just a
 * pressed/released boolean. Every other key is compared and discarded on the spot:
 * nothing else is read into a variable, buffered, logged, or transmitted. During a
 * rebind capture we take exactly one key and immediately return to that behaviour.
 */
class PttHook {
  private hook: {
    on(event: "keydown" | "keyup", cb: (e: { keycode: number }) => void): void;
    start(): void;
    stop(): void;
  } | null = null;
  private keyName: Map<number, string> = new Map();
  private loaded = false;
  private available = false;
  private running = false;

  private keycode: number | null = null;
  private pressed = false;
  private enabled = false; // radio connected + setting on
  private onPtt: ((pressed: boolean) => void) | null = null;
  private capture: ((result: KeyCaptureResult) => void) | null = null;
  private onActive: ((active: boolean) => void) | null = null;
  private onStatus: ((status: PttStatus) => void) | null = null;
  private watchTimer: NodeJS.Timeout | null = null;

  setListener(onPtt: (pressed: boolean) => void) {
    this.onPtt = onPtt;
  }

  /** Report whether the hook is really delivering the key, so Radio knows to use its own. */
  setActiveListener(listener: (active: boolean) => void) {
    this.onActive = listener;
  }

  /** Report capability/permission changes to the shell chrome (banner + settings). */
  setStatusListener(listener: (status: PttStatus) => void) {
    this.onStatus = listener;
  }

  /**
   * Load the native module up front so the chrome can say honestly whether global
   * push-to-talk is even possible on this machine. Loading does NOT start the hook
   * (that still waits for a live Radio connection) and never prompts for anything.
   */
  async probe(): Promise<PttStatus> {
    await this.ensureLoaded();
    const status = this.status();
    this.onStatus?.(status);
    return status;
  }

  private async ensureLoaded(): Promise<boolean> {
    if (this.loaded) return this.available;
    this.loaded = true;
    try {
      const mod = (await import("uiohook-napi")) as {
        uIOhook: PttHook["hook"];
        UiohookKey: Record<string, number>;
      };
      this.hook = mod.uIOhook;
      for (const [name, code] of Object.entries(mod.UiohookKey)) {
        if (!this.keyName.has(code)) this.keyName.set(code, name);
      }
      this.hook!.on("keydown", (e) => this.onKey(e.keycode, true));
      this.hook!.on("keyup", (e) => this.onKey(e.keycode, false));
      this.available = true;
    } catch {
      // Native module unavailable — global PTT is simply off; the app still runs.
      this.available = false;
    }
    return this.available;
  }

  /** The single hot path. Compare-and-discard: no other key is retained. */
  private onKey(keycode: number, pressed: boolean) {
    if (this.capture) {
      if (!pressed) return; // resolve on key-down only
      const resolve = this.capture;
      this.capture = null;
      resolve({ status: "captured", keycode, label: this.labelFor(keycode) });
      this.reconcile();
      return;
    }
    if (!this.enabled || this.keycode === null || keycode !== this.keycode) return;
    this.pressed = pressed;
    this.onPtt?.(pressed);
  }

  /** The key's own release will never arrive once we stop listening for it. */
  private release() {
    if (!this.pressed) return;
    this.pressed = false;
    this.onPtt?.(false);
  }

  private labelFor(keycode: number): string {
    return this.keyName.get(keycode) ?? `Key ${keycode}`;
  }

  setBinding(keycode: number | null) {
    if (keycode !== this.keycode) this.release();
    this.keycode = keycode;
  }

  /** Enable the hook only while Radio is connected and the setting is on. */
  async setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.release();
    await this.reconcile();
  }

  private async reconcile() {
    await this.startOrStop();
    this.onActive?.(this.enabled && this.running && this.status().accessibilityTrusted);
  }

  private async startOrStop() {
    const demanded = this.enabled || this.capture !== null;
    // The key hook is what makes push-to-talk work while the app is tabbed out,
    // and on macOS it reads nothing until the app is trusted for Accessibility.
    // Publish that state the moment the hook is demanded so the chrome's banner
    // can offer the permission instead of leaving a silently dead keybind.
    if (demanded) this.ensureAccessibility();
    // Load on first demand — `available` is false until ensureLoaded has run, so
    // gating on it alone would leave a cold-started app's PTT permanently off.
    if (demanded && !(await this.ensureLoaded())) return;
    const wantRunning = this.available && demanded;
    if (wantRunning && !this.running) {
      try {
        this.hook!.start();
        this.running = true;
      } catch {
        this.running = false;
      }
    } else if (!wantRunning && this.running) {
      try {
        this.hook!.stop();
      } catch {
        // ignore
      }
      this.running = false;
    }
  }

  /**
   * One-shot rebind. Every outcome is distinct: a captured key, the user cancelling,
   * the 10s window expiring, and "this machine has no key hook at all" used to be the
   * same `null`, so settings could not tell the user which had happened.
   */
  async startCapture(): Promise<KeyCaptureResult> {
    if (!(await this.ensureLoaded())) return { status: "unavailable" };
    return new Promise<KeyCaptureResult>((resolve) => {
      const timer = setTimeout(() => {
        if (this.capture) {
          this.capture = null;
          void this.reconcile();
          resolve({ status: "timeout" });
        }
      }, 10_000);
      this.capture = (result) => {
        clearTimeout(timer);
        resolve(result);
      };
      void this.reconcile();
    });
  }

  cancelCapture() {
    if (this.capture) {
      const resolve = this.capture;
      this.capture = null;
      void this.reconcile();
      resolve({ status: "cancelled" });
    }
  }

  status(): PttStatus {
    const darwin = process.platform === "darwin";
    return {
      accessibilityRequired: darwin,
      accessibilityTrusted: darwin
        ? systemPreferences.isTrustedAccessibilityClient(false)
        : true,
      // Before the module has been loaded once we have no evidence either way;
      // `probe()` runs at startup so this is only optimistic for a moment.
      hookAvailable: this.loaded ? this.available : true
    };
  }

  /** Prompt for Accessibility permission (opens the macOS system dialog). */
  requestAccessibility() {
    if (process.platform === "darwin") {
      systemPreferences.isTrustedAccessibilityClient(true);
      this.watchAccessibility();
    }
  }

  /**
   * Keep the chrome's view of the permission current whenever the hook is demanded.
   * The system prompt itself is NOT fired from here: it arrives with no context of
   * its own, so the shell explains what the permission is for first (first-run panel
   * or the chrome banner) and the user asks for it deliberately.
   */
  private ensureAccessibility() {
    const status = this.status();
    this.onStatus?.(status);
    if (!status.accessibilityRequired || status.accessibilityTrusted) return;
    this.watchAccessibility();
  }

  /**
   * Granting Accessibility doesn't notify the app, so poll while we're waiting on
   * it — the hook restarts (and the banner clears) as soon as it lands.
   */
  private watchAccessibility() {
    if (this.watchTimer) return;
    const timer = setInterval(() => {
      const status = this.status();
      this.onStatus?.(status);
      if (!status.accessibilityRequired || status.accessibilityTrusted) {
        clearInterval(timer);
        this.watchTimer = null;
        void this.reconcile();
      }
    }, 2_000);
    timer.unref?.();
    this.watchTimer = timer;
  }
}

export const ptt = new PttHook();
