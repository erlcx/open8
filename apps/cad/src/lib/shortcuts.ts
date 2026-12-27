import { useEffect, useRef } from "react";

/** What to do for each key, as `KeyboardEvent.key` names it: "n", "/", "1", "ArrowDown". */
export type Shortcuts = Record<string, () => void>;

const TYPING = "input, textarea, select, [contenteditable='true']";
/** Dialogs, popovers, menus and select lists all say so when they're open. */
const OPEN_LAYER = ["dialog", "alertdialog", "menu", "listbox"]
  .map((role) => `[role=${role}][data-state=open]`)
  .join();

/**
 * Single-key shortcuts for the screen that's open. They stay quiet while someone types,
 * holds a modifier, or has a dialog or menu open. Print the key on the control it presses.
 */
export function useShortcuts(shortcuts: Shortcuts, enabled = true): void {
  const latest = useRef(shortcuts);
  latest.current = shortcuts;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // Some keyboards need Shift to reach a digit or "/", so it only counts with letters.
      const letter = /^[a-z]$/i.test(event.key);
      if (letter && event.shiftKey) return;

      const run = latest.current[letter ? event.key.toLowerCase() : event.key];
      if (!run) return;
      if (event.target instanceof Element && event.target.closest(TYPING)) return;
      if (document.querySelector(OPEN_LAYER)) return;

      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
