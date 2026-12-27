import { useCallback, useEffect, useState } from "react";

import {
  IDLE_RADIO_STATE,
  type AuthState,
  type DesktopSettings,
  type ProductId,
  type ProductViewError,
  type PttStatus,
  type RadioBridgeState,
  type SavedServer,
  type ServersState,
  type ShellCommunity,
  type UpdateStatus
} from "../shared/contract";
import { shell } from "./shell-api";

export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  useEffect(() => {
    void shell.getAuthState().then(setState);
    return shell.onAuthState(setState);
  }, []);
  return state;
}

export function useRadio(): RadioBridgeState {
  const [state, setState] = useState<RadioBridgeState>(IDLE_RADIO_STATE);
  useEffect(() => {
    void shell.getRadioState().then(setState);
    return shell.onRadioState(setState);
  }, []);
  return state;
}

/** Whether the small radio window is over the game. */
export function useCompactWindow(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    void shell.getCompactWindow().then(setOpen);
    return shell.onCompactWindow(setOpen);
  }, []);
  return open;
}

export function useActiveProduct(): ProductId {
  const [product, setProduct] = useState<ProductId>("cms");
  useEffect(() => {
    void shell.getActiveProduct().then(setProduct);
    return shell.onActiveProduct(setProduct);
  }, []);
  return product;
}

/** The communities saved on this computer, and the open one. */
export function useServers(): { saved: SavedServer[]; active: SavedServer | null } {
  const [{ saved, activeUrl }, setState] = useState<ServersState>({ saved: [], activeUrl: null });
  useEffect(() => {
    void shell.getServers().then(setState);
    return shell.onServers(setState);
  }, []);
  return { saved, active: saved.find((server) => server.url === activeUrl) ?? null };
}

/**
 * What this member can open. Joining, setup and rank changes happen inside the
 * product views, which this renderer can't observe, so it asks again whenever the
 * titlebar takes focus: that's the moment someone reaches for a tab.
 */
export function useCommunity(): ShellCommunity | null {
  const [community, setCommunity] = useState<ShellCommunity | null>(null);
  useEffect(() => {
    const refresh = () => void shell.getCommunity().then(setCommunity);
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  return community;
}

export function useSettings(): DesktopSettings | null {
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  useEffect(() => {
    void shell.getSettings().then(setSettings);
    return shell.onSettings(setSettings);
  }, []);
  return settings;
}

/**
 * Push-to-talk capability: whether the native key hook loaded at all, and (macOS)
 * whether the app is trusted for Accessibility. Main pushes updates while it waits
 * on the user, so the chrome stops nagging the moment the permission is granted.
 */
export function usePttStatus(): PttStatus | null {
  const [status, setStatus] = useState<PttStatus | null>(null);
  useEffect(() => {
    void shell.getPttStatus().then(setStatus);
    return shell.onPttStatus(setStatus);
  }, []);
  return status;
}

export function useWindowMaximized(): boolean {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    void shell.getWindowState().then((state) => setMaximized(state.maximized));
    return shell.onWindowState((state) => setMaximized(state.maximized));
  }, []);
  return maximized;
}

export function useUpdateStatus(): UpdateStatus {
  const [status, setStatus] = useState<UpdateStatus>({ state: "idle" });
  useEffect(() => {
    void shell.getUpdateStatus().then(setStatus);
    return shell.onUpdateStatus(setStatus);
  }, []);
  return status;
}

/** A product view that failed to load or crashed; the shell owns the retry. */
export function useViewError(): ProductViewError | null {
  const [error, setError] = useState<ProductViewError | null>(null);
  useEffect(() => {
    void shell.getViewError().then(setError);
    return shell.onViewError(setError);
  }, []);
  return error;
}

/** True until the first-run panel has been dismissed once on this machine. */
export function useFirstRun(active: boolean): { show: boolean; dismiss: () => void } {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void shell.needsFirstRun().then((needed) => {
      if (!cancelled) setShow(needed);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const dismiss = useCallback(() => {
    setShow(false);
    shell.ackFirstRun();
  }, []);

  return { show, dismiss };
}
