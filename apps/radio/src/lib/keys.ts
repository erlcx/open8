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

const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

/** A key as it's printed on the keyboard: "KeyV" is V, "AltRight" is Right Alt. */
export function formatKeyCode(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (/^Numpad./.test(code)) return `Num ${code.slice(6)}`;
  const name = NAMES[code] ?? code;
  return isMac ? name.replace("Alt", "Option") : name;
}
