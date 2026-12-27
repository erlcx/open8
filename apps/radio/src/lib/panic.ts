import type { PanicAlert } from "@open8/types";

/** How often the alarm repeats while nobody has answered. */
export const PANIC_TONE_EVERY_MS = 2_500;

/**
 * Whether the alarm sounds here: for people on the channel the call came from, until
 * someone answers. Not for the caller, whose open microphone would send it to everyone.
 */
export function panicRings(
  panics: PanicAlert[],
  me: { membershipId: string; channelId: string | null; deafened: boolean }
): boolean {
  if (!me.channelId || me.deafened) return false;
  return panics.some(
    (panic) =>
      panic.channelId === me.channelId &&
      panic.membershipId !== me.membershipId &&
      panic.acknowledgedAt === null
  );
}
