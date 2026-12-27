import { useEffect, useRef, useSyncExternalStore } from "react";
import { useSession } from "@open8/app-shell";

import { onBoardChange } from "../features/live/dispatch-realtime";
import { useLiveState } from "../features/live/live-state";
import { useCad } from "../features/shell/cad-context";
import { canRunBoard } from "./access";
import { useCallPriorities } from "./cad-options";
import { useServiceFilter } from "./service-filter";

// --- sound ----------------------------------------------------------------------

type Tone = "assigned" | "urgent" | "panic" | "emergency";

/** Frequency in Hz, when it starts and how long it lasts, both in seconds. */
type Note = [frequency: number, at: number, length: number];

/** Told apart by rhythm as much as by pitch, over the noise of a game. */
const TONES: Record<Tone, { wave: OscillatorType; notes: Note[] }> = {
  // Two steps up.
  assigned: { wave: "triangle", notes: [[660, 0, 0.14], [990, 0.16, 0.24]] },
  // Three quick beeps.
  urgent: { wave: "square", notes: [[880, 0, 0.09], [880, 0.14, 0.09], [880, 0.28, 0.09]] },
  // A siren, high and low.
  panic: {
    wave: "sawtooth",
    notes: [[960, 0, 0.18], [640, 0.18, 0.18], [960, 0.36, 0.18], [640, 0.54, 0.18], [960, 0.72, 0.18], [640, 0.9, 0.18]]
  },
  // A telephone ringing twice.
  emergency: {
    wave: "sine",
    notes: [[440, 0, 0.3], [480, 0, 0.3], [440, 0.45, 0.3], [480, 0.45, 0.3]]
  }
};

const MUTED_KEY = "open8.cad.alerts-muted";

/** `blocked`: browsers keep a page silent until someone clicks or types in it. */
export type AlertSound = "on" | "muted" | "blocked";

let audio: AudioContext | null = null;
let muted = readMuted();
const soundListeners = new Set<() => void>();

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === "1";
  } catch {
    return false;
  }
}

function currentSound(): AlertSound {
  if (muted) return "muted";
  return audio?.state === "running" ? "on" : "blocked";
}

const soundChanged = () => soundListeners.forEach((listener) => listener());

function subscribeToSound(listener: () => void) {
  soundListeners.add(listener);
  return () => soundListeners.delete(listener);
}

/** Only does something from inside a click or key press, or where the browser trusts us already. */
function unlockAudio() {
  if (!audio) {
    audio = new AudioContext();
    audio.onstatechange = soundChanged;
  }
  if (audio.state !== "running") void audio.resume().then(soundChanged, () => undefined);
}

function play(tone: Tone) {
  if (currentSound() !== "on" || !audio) return;
  const { wave, notes } = TONES[tone];
  const start = audio.currentTime + 0.02;
  for (const [frequency, at, length] of notes) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = wave;
    oscillator.frequency.value = frequency;
    // Fading in and out keeps each note from clicking.
    gain.gain.setValueAtTime(0, start + at);
    gain.gain.linearRampToValueAtTime(0.12, start + at + 0.01);
    gain.gain.setValueAtTime(0.12, start + at + length - 0.02);
    gain.gain.linearRampToValueAtTime(0, start + at + length);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start + at);
    oscillator.stop(start + at + length);
  }
}

/** Whether alerts can be heard, and the one switch for them, remembered on this device. */
export function useAlertSound() {
  const sound = useSyncExternalStore(subscribeToSound, currentSound);
  return {
    sound,
    setMuted: (next: boolean) => {
      muted = next;
      try {
        localStorage.setItem(MUTED_KEY, next ? "1" : "0");
      } catch {
        // Private windows may refuse. It still counts until the page closes.
      }
      if (!next) unlockAudio();
      soundChanged();
    }
  };
}

// --- the tab's title --------------------------------------------------------------

let ownTitle: string | null = null;
let titleIsPanic = false;

const isSeen = () => document.visibilityState === "visible" && document.hasFocus();

/** Put the alert in the tab's title until someone looks. A panic isn't replaced by less. */
function showInTitle(text: string, panic: boolean) {
  if (isSeen() || (titleIsPanic && !panic)) return;
  ownTitle ??= document.title;
  titleIsPanic = panic;
  document.title = text;
}

function restoreTitle() {
  if (ownTitle === null || !isSeen()) return;
  document.title = ownTitle;
  ownTitle = null;
  titleIsPanic = false;
}

// --- what alerts ------------------------------------------------------------------

interface DesktopBridge {
  notify?: (notification: { title: string; body?: string }) => void;
}

function raise(tone: Tone, title: string, body?: string) {
  play(tone);
  showInTitle(title, tone === "panic");
  // The desktop app is usually behind the game, where nobody sees its title.
  if (!isSeen()) (window as { open8?: DesktopBridge }).open8?.notify?.({ title, body });
}

let ownAssignments = 0;

/** Take a call without being told you were sent to it. */
export async function withoutAlert<T>(assign: () => Promise<T>): Promise<T> {
  ownAssignments += 1;
  try {
    return await assign();
  } finally {
    // The board's update can land just after the answer to the request.
    window.setTimeout(() => (ownAssignments -= 1), 1_000);
  }
}

/**
 * Sounds for what can't wait: a call you're sent to, a call at the highest priority,
 * someone's panic, and a 911 for whoever runs the board. Mounted once, in the shell.
 */
export function Alerts() {
  const access = useCad();
  const priorities = useCallPriorities();
  const { data: session } = useSession();
  const accountId = session?.account?.id;

  const topPriority = priorities.offered[0]?.key;
  const { membershipId } = access;

  useEffect(
    () =>
      onBoardChange((before, after) => {
        const known = new Set(before.panics.map((panic) => panic.id));
        const panic = after.panics.find(
          (entry) => !known.has(entry.id) && entry.membershipId !== membershipId
        );
        if (panic) {
          raise("panic", `Panic: ${panic.callsign ?? panic.name}`, panic.channelName ?? undefined);
          return;
        }

        const callOf = (board: typeof after) =>
          board.units.find((unit) => unit.membershipId === membershipId)?.assignedCallId ?? null;
        const assignedTo = callOf(after);
        if (assignedTo && assignedTo !== callOf(before) && ownAssignments === 0) {
          const call = after.calls.find((entry) => entry.id === assignedTo);
          if (call && call.createdByAccountId !== accountId) {
            raise("assigned", `#${call.callNumber} ${call.type}`, call.location ?? undefined);
            return;
          }
        }

        const knownCalls = new Set(before.calls.map((call) => call.id));
        const urgent = after.calls.find(
          (call) =>
            call.priority === topPriority &&
            !knownCalls.has(call.id) &&
            call.createdByAccountId !== accountId
        );
        if (urgent) {
          raise("urgent", `#${urgent.callNumber} ${urgent.type}`, urgent.location ?? undefined);
        }
      }),
    [membershipId, accountId, topPriority]
  );

  useEmergencyAlerts(canRunBoard(access));

  useEffect(() => {
    // Someone who came here by clicking a link in this tab is trusted already.
    if (navigator.userActivation?.hasBeenActive) unlockAudio();
    const events = ["pointerdown", "keydown"] as const;
    events.forEach((event) => window.addEventListener(event, unlockAudio));
    window.addEventListener("focus", restoreTitle);
    document.addEventListener("visibilitychange", restoreTitle);
    return () => {
      events.forEach((event) => window.removeEventListener(event, unlockAudio));
      window.removeEventListener("focus", restoreTitle);
      document.removeEventListener("visibilitychange", restoreTitle);
    };
  }, []);

  return null;
}

/** 911 calls made in the game, for the services this device asked for. They come with the game's own feed, not with the board. */
function useEmergencyAlerts(enabled: boolean) {
  const { state, status } = useLiveState();
  const { wants } = useServiceFilter();
  const known = useRef<Set<string> | null>(null);
  const live = enabled && status === "live";
  const calls = state?.incomingCalls;

  useEffect(() => {
    if (!live || !calls) {
      known.current = null;
      return;
    }
    const before = known.current;
    known.current = new Set([...(before ?? []), ...calls.map((call) => call.externalId)]);
    // Only calls that weren't there before, so changing the filter is silent.
    const fresh =
      before &&
      calls.find((call) => !before.has(call.externalId) && !call.clearedAt && wants(call));
    if (!fresh) return;
    const title = fresh.team ? `New 911 call for ${fresh.team}` : "New 911 call";
    raise("emergency", title, fresh.description || undefined);
  }, [live, calls]);
}
