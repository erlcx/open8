import { useEffect, useState } from "react";

import { heldMouseButtons, mouseInput } from "../../lib/keys";
import type { Open8Bridge } from "../../lib/desktop";
import type { VoiceEngine } from "../../lib/voice/voice-engine";

/**
 * What has focus only because it was clicked. Noted as it gets focus, because browsers count
 * it as keyboard focus from the first key press on.
 */
let clicked: EventTarget | null = null;
document.addEventListener("focusin", ({ target }) => {
  clicked = target instanceof Element && !target.matches(":focus-visible") ? target : null;
});

/**
 * Whether this keydown belongs to whatever has focus. Typing always does. Space also works
 * the focused button for keyboard users, but not one that only has focus from being clicked.
 */
function isTakenByFocus(event: KeyboardEvent): boolean {
  const { target } = event;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.matches("input, textarea, select")) return true;
  return (
    (event.code === "Space" || event.code === "Enter") &&
    target !== clicked &&
    target.closest("button, a, summary, [role]") !== null
  );
}

/** Hold-to-talk on the chosen key or mouse button while this page has focus. */
export function usePushToTalk(engine: VoiceEngine, input: string, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== input || isTakenByFocus(event)) return;
      // Space would otherwise scroll the page, or press the button that was clicked last.
      event.preventDefault();
      if (!event.repeat) engine.setPttActive(true);
    };
    const release = () => engine.setPttActive(false);
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== input) return;
      // Firefox presses the focused button on keyup.
      if (!isTakenByFocus(event)) event.preventDefault();
      release();
    };

    let holding = false;
    const onMouseDown = (event: MouseEvent) => {
      if (mouseInput(event.button) !== input) return;
      holding = true;
      engine.setPttActive(true);
    };
    const onMouseUp = (event: MouseEvent) => {
      if (mouseInput(event.button) !== input) return;
      holding = false;
      release();
    };
    // It may have been let go where the page couldn't see it.
    const onMouseMove = (event: MouseEvent) => {
      if (!holding || heldMouseButtons(event).includes(input)) return;
      holding = false;
      release();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousedown", onMouseDown, { capture: true });
    window.addEventListener("mouseup", onMouseUp, { capture: true });
    window.addEventListener("mousemove", onMouseMove, { capture: true });
    // The keyup goes elsewhere once the page isn't in front, so the key would "stick".
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousedown", onMouseDown, { capture: true });
      window.removeEventListener("mouseup", onMouseUp, { capture: true });
      window.removeEventListener("mousemove", onMouseMove, { capture: true });
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
      release();
    };
  }, [engine, input, enabled]);
}

/** Turns the microphone off and on with one press, while this page has focus. */
export function useMuteKey(engine: VoiceEngine, input: string | null, enabled: boolean) {
  useEffect(() => {
    if (!enabled || input === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== input || event.repeat || isTakenByFocus(event)) return;
      event.preventDefault();
      engine.toggleMute();
    };
    const onMouseDown = (event: MouseEvent) => {
      if (mouseInput(event.button) === input) engine.toggleMute();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown, { capture: true });
    };
  }, [engine, input, enabled]);
}

/**
 * Keeps the browser's own hands off a mouse button that's in use here: going back or forward,
 * opening a link in a new tab, scrolling. Also while off the radio, when pressing it early
 * would otherwise leave the page.
 */
export function useReservedMouseButtons(inputs: (string | null)[]) {
  const reserved = inputs.join();
  useEffect(() => {
    const onMouse = (event: MouseEvent) => {
      const input = mouseInput(event.button);
      if (input && reserved.split(",").includes(input)) event.preventDefault();
    };
    // Browsers differ in which of these they act on.
    const events = ["mousedown", "mouseup", "auxclick"] as const;
    for (const event of events) window.addEventListener(event, onMouse, { capture: true });
    return () => {
      for (const event of events) window.removeEventListener(event, onMouse, { capture: true });
    };
  }, [reserved]);
}

/**
 * Push-to-talk from the desktop shell's own hook. Returns what it's listening for; while it
 * isn't, the page's own key does the job.
 */
export function useDesktopPushToTalk(engine: VoiceEngine, bridge: Open8Bridge | null) {
  const [input, setInput] = useState<string | null>(null);
  useEffect(
    () => bridge?.onPushToTalk?.(({ pressed }) => engine.setPttActive(pressed)),
    [engine, bridge]
  );
  useEffect(() => bridge?.onGlobalPttChange?.(setInput), [bridge]);
  return input;
}
