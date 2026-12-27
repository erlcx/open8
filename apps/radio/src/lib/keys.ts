/** The keys the desktop app reports have names of their own, close to the browser's. */
const NAMES: Record<string, string> = {
  ControlLeft: "Ctrl",
  Ctrl: "Ctrl",
  ControlRight: "Right Ctrl",
  CtrlRight: "Right Ctrl",
  ShiftLeft: "Shift",
  ShiftRight: "Right Shift",
  AltLeft: "Alt",
  AltRight: "Right Alt",
  MetaLeft: "Command",
  MetaRight: "Right Command"
};

/** The mouse buttons that can be used, by `MouseEvent.button`, as players know them. */
const MOUSE_BUTTONS: Record<number, { name: string; bit: number }> = {
  1: { name: "Middle mouse", bit: 4 },
  3: { name: "Mouse 4", bit: 8 },
  4: { name: "Mouse 5", bit: 16 }
};

/** What a mouse button is saved as. Null for left and right, which have a job already. */
export function mouseInput(button: number): string | null {
  return MOUSE_BUTTONS[button]?.name ?? null;
}

/** The usable mouse buttons held down during this event. */
export function heldMouseButtons(event: MouseEvent): string[] {
  return Object.values(MOUSE_BUTTONS)
    .filter(({ bit }) => (event.buttons & bit) !== 0)
    .map(({ name }) => name);
}

const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

/** A key as it's printed on the keyboard: "KeyV" is V, "AltRight" is Right Alt. Mouse buttons stay as they are. */
export function formatKeyCode(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (/^Numpad./.test(code)) return `Num ${code.slice(6)}`;
  const name = NAMES[code] ?? code;
  return isMac ? name.replace("Alt", "Option") : name;
}
