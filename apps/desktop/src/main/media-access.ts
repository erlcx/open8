import { systemPreferences } from "electron";

/**
 * macOS gates the microphone behind a TCC prompt that only appears when the app
 * asks for it, and a packaged build that never asks is simply denied — a voice app
 * that hears nothing, with no error anywhere. Ask once, before Radio needs it.
 * Windows and Linux have no equivalent prompt, so this is a no-op there.
 */
export async function requestMicrophoneAccess(): Promise<boolean> {
  if (process.platform !== "darwin") return true;
  try {
    if (systemPreferences.getMediaAccessStatus("microphone") === "granted") return true;
    return await systemPreferences.askForMediaAccess("microphone");
  } catch {
    // Never let a permission probe take the app down; Radio surfaces its own
    // "No microphone" connection state if the device is unusable.
    return false;
  }
}
