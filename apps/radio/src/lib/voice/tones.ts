/**
 * Subtle, generated PTT tones (no bundled audio assets). A short two-tone blip on
 * transmit start and a single lower tone on transmit end, synthesized with the Web
 * Audio API so they stay tiny and never touch the network. Kept quiet by design.
 */

let toneContext: AudioContext | null = null;

function ctx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!toneContext) {
    toneContext = new Ctor();
  }
  // Browsers suspend audio contexts until a user gesture; PTT is a keypress, so
  // resuming here is allowed.
  if (toneContext.state === "suspended") {
    void toneContext.resume();
  }
  return toneContext;
}

function beep(frequency: number, startAt: number, durationMs: number, gainValue: number) {
  const audio = ctx();
  if (!audio) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "sine";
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
