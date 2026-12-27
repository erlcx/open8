import { app } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  DEFAULT_SETTINGS,
  defaultPttBinding,
  type DesktopSettings,
  type ServersState
} from "../shared/contract";

/**
 * A tiny hand-rolled JSON settings store in userData (no electron-store dep —
 * matches the repo's minimalism). Only shell-owned settings live here: PTT key,
 * tray/startup behaviour, notification prefs. Device/volume settings stay in the
 * Radio app's own localStorage — we never duplicate them.
 */
/** Remembered window geometry, so the app reopens where it was left. */
export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

/** The small radio window: whether it's in use, and where it was left. */
export interface CompactWindowState {
  open: boolean;
  x?: number;
  y?: number;
}

interface StoreFlags {
  sawTrayExplainer: boolean;
  sawFirstRun: boolean;
  bounds: WindowBounds | null;
  compactWindow: CompactWindowState;
  servers: ServersState;
}

class SettingsStore {
  private file: string;
  private cache: DesktopSettings;
  private listeners = new Set<(s: DesktopSettings) => void>();
  /** Internal flags that aren't part of the public settings surface. */
  private flags: StoreFlags = {
    sawTrayExplainer: false,
    sawFirstRun: false,
    bounds: null,
    compactWindow: { open: false },
    servers: { saved: [], activeUrl: null }
  };

  constructor() {
    const dir = app.getPath("userData");
    this.file = join(dir, "open8-settings.json");
    this.cache = this.load(dir);
  }

  private load(dir: string): DesktopSettings {
    try {
      mkdirSync(dir, { recursive: true });
      const raw = JSON.parse(readFileSync(this.file, "utf8")) as Partial<DesktopSettings> & {
        _flags?: Partial<StoreFlags>;
      };
      if (raw._flags) {
        this.flags.sawTrayExplainer = Boolean(raw._flags.sawTrayExplainer);
        this.flags.sawFirstRun = Boolean(raw._flags.sawFirstRun);
        this.flags.bounds = normalizeBounds(raw._flags.bounds);
        this.flags.compactWindow = normalizeCompactWindow(raw._flags.compactWindow);
        this.flags.servers = raw._flags.servers ?? this.flags.servers;
      }
      return this.withPttBinding({
        ...DEFAULT_SETTINGS,
        ...raw,
        notifications: { ...DEFAULT_SETTINGS.notifications, ...(raw.notifications ?? {}) }
      });
    } catch {
      return this.withPttBinding({ ...DEFAULT_SETTINGS });
    }
  }

  /**
   * Fill in the platform's default PTT key when nothing is bound. Settings has no
   * unbind control — only Rebind — so a null keycode always means "never chose one",
   * never "deliberately off", and the enable checkbox is the real off switch.
   */
  private withPttBinding(value: DesktopSettings): DesktopSettings {
    if (value.pttKeycode !== null) return value;
    const binding = defaultPttBinding(process.platform);
    return { ...value, pttKeycode: binding.keycode, pttLabel: binding.label };
  }

  private persist() {
    try {
      writeFileSync(
        this.file,
        JSON.stringify({ ...this.cache, _flags: this.flags }, null, 2),
        "utf8"
      );
    } catch {
      // Best-effort; a failed write must never crash the app.
    }
  }

  get(): DesktopSettings {
    return this.cache;
  }

  update(patch: Partial<DesktopSettings>): DesktopSettings {
    this.cache = {
      ...this.cache,
      ...patch,
      notifications: { ...this.cache.notifications, ...(patch.notifications ?? {}) }
    };
    this.persist();
    for (const listener of this.listeners) listener(this.cache);
    return this.cache;
  }

  sawTrayExplainer(): boolean {
    return this.flags.sawTrayExplainer;
  }

  markTrayExplainerSeen() {
    this.flags.sawTrayExplainer = true;
    this.persist();
  }

  /** False until the first-run panel (tray, PTT key, permissions) is dismissed. */
  sawFirstRun(): boolean {
    return this.flags.sawFirstRun;
  }

  markFirstRunSeen() {
    if (this.flags.sawFirstRun) return;
    this.flags.sawFirstRun = true;
    this.persist();
  }

  bounds(): WindowBounds | null {
    return this.flags.bounds;
  }

  saveBounds(bounds: WindowBounds) {
    this.flags.bounds = bounds;
    this.persist();
  }

  compactWindow(): CompactWindowState {
    return this.flags.compactWindow;
  }

  saveCompactWindow(state: CompactWindowState) {
    this.flags.compactWindow = state;
    this.persist();
  }

  servers(): ServersState {
    return this.flags.servers;
  }

  saveServers(servers: ServersState) {
    this.flags.servers = servers;
    this.persist();
  }

  subscribe(listener: (s: DesktopSettings) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** Ignore geometry that can't be trusted (a corrupt file). */
function normalizeBounds(value: unknown): WindowBounds | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const width = raw.width;
  const height = raw.height;
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 400 || height < 300) {
    return null;
  }
  return {
    x: typeof raw.x === "number" && Number.isFinite(raw.x) ? Math.round(raw.x) : undefined,
    y: typeof raw.y === "number" && Number.isFinite(raw.y) ? Math.round(raw.y) : undefined,
    width: Math.round(width),
    height: Math.round(height),
    maximized: raw.maximized === true
  };
}

function normalizeCompactWindow(value: unknown): CompactWindowState {
  const { open, x, y } = (value ?? {}) as Record<string, unknown>;
  const placed = Number.isInteger(x) && Number.isInteger(y);
  return { open: open === true, ...(placed ? { x: x as number, y: y as number } : {}) };
}

let store: SettingsStore | null = null;
/** Lazily created after `app` is ready (userData path needs the app). */
export function settings(): SettingsStore {
  if (!store) store = new SettingsStore();
  return store;
}
