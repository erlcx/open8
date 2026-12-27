/**
 * Whether this app is running inside the OpenTen8 desktop shell (`window.openten8` is the
 * preload bridge). Product apps hide their own top bars there — the shell chrome
 * owns product switching and the account menu. Deliberately not a global
 * type augmentation: apps that use the full bridge (Radio) type it themselves.
 */
export function isDesktopShell(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as { openten8?: { isDesktop?: boolean } }).openten8;
  return bridge?.isDesktop === true;
}
