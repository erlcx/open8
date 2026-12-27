import { systemPreferences } from "electron";

import {
  MOUSE_BUTTONS,
  type InputAction,
  type InputBinding,
  type InputCaptureResult,
  type PttStatus
} from "../shared/contract";

/** uiohook's numbers for the mouse buttons nothing can be bound to. */
const LEFT = 1;
const RIGHT = 2;

const ACTIONS: readonly InputAction[] = ["ptt", "mute"];
type Bindings = Record<InputAction, InputBinding | null>;

/** The part of uiohook-napi used here. It types the mouse button as unknown. */
interface Hook {
  on(event: "keydown" | "keyup", cb: (e: { keycode: number }) => void): void;
  on(event: "mousedown" | "mouseup", cb: (e: { button: unknown }) => void): void;
  start(): void;
  stop(): void;
}

/**
 * Global push-to-talk and mute via a low-level input hook (uiohook-napi). The hook reads
 * presses AND releases (Electron's globalShortcut has no release, and no mouse) and — this
 * is the whole safety story — matches ONLY the bound key or mouse button, forwarding just
 * what it's for and whether it's down. Everything else is compared and discarded on the
 * spot: nothing is read into a variable, buffered, logged, or transmitted, and nothing
 * listens to where the mouse is. During a rebind we take exactly one press and immediately
 * return to that behaviour.
 */
class InputHook {
  private hook: Hook | null = null;
  private keyName: Map<number, string> = new Map();
  private loaded = false;
  private available = false;
  private running = false;

  private bindings: Bindings = { ptt: null, mute: null };
  /** What is held down now. */
  private pressed = new Set<InputAction>();
  private enabled = false; // radio connected + setting on
  private onInput: ((action: InputAction, pressed: boolean) => void) | null = null;
  private capture: ((result: InputCaptureResult) => void) | null = null;
  private onActive: ((active: boolean) => void) | null = null;
  private onStatus: ((status: PttStatus) => void) | null = null;
  private watchTimer: NodeJS.Timeout | null = null;

  setListener(onInput: (action: InputAction, pressed: boolean) => void) {
    this.onInput = onInput;
  }

  /** Report whether the hook is really delivering, so Radio knows to use its own. */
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
        uIOhook: Hook;
        UiohookKey: Record<string, number>;
      };
      this.hook = mod.uIOhook;
      for (const [name, code] of Object.entries(mod.UiohookKey)) {
        if (!this.keyName.has(code)) this.keyName.set(code, name);
      }
      this.hook.on("keydown", (e) => this.onPress("key", e.keycode, true));
      this.hook.on("keyup", (e) => this.onPress("key", e.keycode, false));
      this.hook.on("mousedown", (e) => this.onPress("mouse", Number(e.button), true));
      this.hook.on("mouseup", (e) => this.onPress("mouse", Number(e.button), false));
      this.available = true;
    } catch {
      // Native module unavailable — global PTT is simply off; the app still runs.
      this.available = false;
    }
    return this.available;
  }

  /** The single hot path. Compare-and-discard: nothing else is retained. */
  private onPress(device: InputBinding["device"], code: number, pressed: boolean) {
    if (this.capture) {
      if (pressed) this.finishCapture(device, code);
      return;
    }
    if (!this.enabled) return;
    for (const action of ACTIONS) {
      const binding = this.bindings[action];
      if (binding?.device !== device || binding.code !== code) continue;
      // Holding a key repeats the press.
      if (this.pressed.has(action) === pressed) continue;
      if (pressed) this.pressed.add(action);
      else this.pressed.delete(action);
      this.onInput?.(action, pressed);
    }
  }

  private finishCapture(device: InputBinding["device"], code: number) {
    // The left button still has to work the settings.
    if (device === "mouse" && code === LEFT) return;
    let result: InputCaptureResult;
    if (device === "mouse" && code === RIGHT) {
      result = { status: "refused" };
    } else {
      const label =
        device === "key" ? (this.keyName.get(code) ?? `Key ${code}`) : MOUSE_BUTTONS[code];
      if (!label) return;
      result = { status: "captured", input: { device, code, label } };
    }
    const resolve = this.capture!;
    this.capture = null;
    resolve(result);
    void this.reconcile();
  }

  /** The release of whatever is held will never arrive once we stop listening for it. */
  private release() {
    for (const action of this.pressed) this.onInput?.(action, false);
    this.pressed.clear();
  }

  setBindings(bindings: Bindings) {
    const same = ACTIONS.every(
      (action) =>
        bindings[action]?.device === this.bindings[action]?.device &&
        bindings[action]?.code === this.bindings[action]?.code
    );
    if (!same) this.release();
    this.bindings = bindings;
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
    // The hook is what makes push-to-talk work while the app is tabbed out,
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
   * One-shot rebind. Every outcome is distinct: a captured press, the user cancelling,
   * the 10s window expiring, and "this machine has no hook at all" used to be the
   * same `null`, so settings could not tell the user which had happened.
   */
  async startCapture(): Promise<InputCaptureResult> {
    if (!(await this.ensureLoaded())) return { status: "unavailable" };
    return new Promise<InputCaptureResult>((resolve) => {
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

export const inputHook = new InputHook();
