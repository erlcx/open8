/**
 * Whether this app is running inside the Open8 desktop shell (`window.open8` is the
 * preload bridge). Product apps hide their own top bars there — the shell chrome
 * owns product switching and the account menu. Deliberately not a global
 * type augmentation: apps that use the full bridge (Radio) type it themselves.
 */
export function isDesktopShell(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as { open8?: { isDesktop?: boolean } }).open8;
  return bridge?.isDesktop === true;
}
