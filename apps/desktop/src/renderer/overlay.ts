import { useEffect, type RefObject } from "react";

import { shell } from "./shell-api";

/**
 * Overlay bookkeeping for the titlebar-sized chrome view. Several overlays can
 * change state in the same tick (picking "Settings" opens the dialog while the
 * account menu is still closing), so a boolean would race — last write wins and
 * the view shrinks under an open dialog. Count open overlays instead; the main
 * process only sees the aggregate.
 */
let openOverlays = 0;

function pushOverlay(): () => void {
  openOverlays += 1;
  if (openOverlays === 1) shell.setOverlayOpen(true);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openOverlays = Math.max(0, openOverlays - 1);
    if (openOverlays === 0) shell.setOverlayOpen(false);
  };
}

/** Keep the chrome view grown while `open` is true. */
export function useOverlay(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    return pushOverlay();
  }, [open]);
}

/**
 * Report the chrome bar's rendered height to the main process, which sits the
 * product views flush beneath it. The bar's height comes from CSS in this process,
 * so measuring it is the only way the two can't drift apart — hand-kept constants
 * in the main process had already fallen 4px short of the titlebar.
 */
export function useReportedBarHeight<T extends HTMLElement>(ref: RefObject<T | null>): void {
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const report = () => shell.reportBarHeight(node.getBoundingClientRect().height);
    report();
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
}
