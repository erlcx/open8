import type { ShellBridge } from "../preload/chrome";

declare global {
  interface Window {
    /** Optional: a preload that failed to load leaves it undefined. */
    shell?: ShellBridge;
  }
}

const bridge = typeof window === "undefined" ? undefined : window.shell;

/** False when the chrome preload didn't run — the renderer shows a shell error. */
export const shellAvailable = bridge !== undefined;

/**
 * The `window.shell` bridge, exposed by the chrome preload.
 *
 * Reading it at module scope used to be enough to blank the window permanently: if
 * the preload failed, `shell.platform` threw during module evaluation, React never
 * mounted, and the app showed nothing at all with no way to find out why. Fall back
 * to an inert bridge so the renderer survives long enough to say what happened.
 */
export const shell: ShellBridge = bridge ?? inertBridge();

function inertBridge(): ShellBridge {
  const values: Record<string, unknown> = {
    platform: "unknown",
    version: "",
    devLoginEnabled: false
  };
  return new Proxy({} as ShellBridge, {
    get: (_target, property) =>
      typeof property === "string" && property in values ? values[property] : () => undefined
  });
}
