/**
 * Subtle, generated PTT tones (no bundled audio assets). A short two-tone blip on
 * transmit start and a single lower tone on transmit end, synthesized with the Web
 * Audio API so they stay tiny and never touch the network. Kept quiet by design.
 */

let toneContext: AudioContext | null = null;
const soundListeners = new Set<() => void>();

/** Hear about the browser letting the page make sound, or not any more. */
export function subscribeToSound(listener: () => void): () => void {
  soundListeners.add(listener);
  return () => soundListeners.delete(listener);
}

/** Whether the browser is waiting for a click before this page may make sound. */
export function isSoundBlocked(): boolean {
  return toneContext !== null && toneContext.state !== "running";
}

/** Ask to make sound. Only a click or a key press gets a yes from most browsers. */
export function unlockSound() {
  ctx();
  for (const listener of soundListeners) listener();
}

function ctx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!toneContext) {
    toneContext = new Ctor();
    toneContext.onstatechange = () => {
      for (const listener of soundListeners) listener();
    };
  }
  // Browsers suspend audio contexts until a user gesture; PTT is a keypress, so
  // resuming here is allowed.
  if (toneContext.state === "suspended") {
    void toneContext.resume();
  }
  return toneContext;
}

function beep(frequency: number, startAt: number, durationMs: number, gainValue: number, type: OscillatorType = "sine") {
  const audio = ctx();
  if (!audio) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  // Short attack/decay envelope so the blip never clicks.
  const t0 = audio.currentTime + startAt;
  const t1 = t0 + durationMs / 1000;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(gainValue, t0 + 0.008);
  gain.gain.linearRampToValueAtTime(0, t1);
  osc.connect(gain).connect(audio.destination);
  osc.start(t0);
  osc.stop(t1 + 0.02);
}

/** A rising two-tone blip when transmission begins. */
export function playStartTone() {
  beep(660, 0, 70, 0.06);
  beep(990, 0.07, 80, 0.06);
}

/** A single soft lower tone when transmission ends. */
export function playEndTone() {
  beep(520, 0, 90, 0.05);
}

/**
 * The "channel busy" refusal on a one-at-a-time channel: two flat low blips, the
 * shape every radio uses for a denied key-up, so it can't be mistaken for a start.
 */
export function playBusyTone() {
  beep(300, 0, 90, 0.05);
  beep(300, 0.12, 90, 0.05);
}

/** Two falling notes, twice: seconds left before a long transmission is cut. */
export function playCutoffTone() {
  beep(880, 0, 80, 0.05);
  beep(700, 0.1, 80, 0.05);
  beep(880, 0.3, 80, 0.05);
  beep(700, 0.4, 80, 0.05);
}

/** The microphone was turned off (down) or on (up) from outside this page. */
export function playMuteTone(muted: boolean) {
  beep(muted ? 620 : 440, 0, 70, 0.05);
  beep(muted ? 440 : 620, 0.08, 90, 0.05);
}

/**
 * Someone needs help: three hard, high double beeps. Nothing else on the radio is this
 * loud or uses this shape. `volume` is the listener's own, 0 to 1.
 */
export function playPanicTone(volume: number) {
  // Even turned right down, a call for help can be heard.
  const loudness = 0.12 * Math.max(0.25, volume);
  for (const at of [0, 0.32, 0.64]) {
    beep(1480, at, 110, loudness, "square");
    beep(1110, at + 0.13, 110, loudness, "square");
  }
}
