import type { RadioParticipant } from "@open8/types";

import type { FloorHolder } from "./floor";
import type { VoiceSnapshot } from "./voice-engine";

/**
 * What the talk area says. There is one answer at a time, worked out in one place, so the
 * full view, the compact view and the desktop app's small window can't disagree.
 */
export interface TalkView {
  state: "off" | "clear" | "talking" | "on-air" | "blocked";
  /** The biggest words on the screen: a callsign, or what's going on. */
  title: string;
  /** The line under it. `since` counts up behind it. */
  sentence: string;
  /** The same line where there's little room. */
  shortSentence: string;
  since: number | null;
  /** Who else is talking at the same time, by callsign. */
  also: string[];
  /** What holding the button does right now, or why it does nothing. */
  hint: string;
  shortHint: string;
  /** The channel whoever is named is talking on, when it isn't the one this member talks on. */
  elsewhere: string | null;
  /** Whether holding the button could get them on air. */
  canTalk: boolean;
}

/** Someone talking on a channel this member only listens to. */
export interface HeardTalker {
  channelId: string;
  channelName: string;
  /** Callsign, or their name without one. */
  short: string;
  callsign: string | null;
  name: string;
  at: number;
}

interface TalkInput {
  voice: VoiceSnapshot;
  /** Who is on the same channel. */
  people: RadioParticipant[];
  /** Who is talking on the other channels they hear. */
  heard: HeardTalker[];
  /** The key to hold, or null where there's no keyboard. */
  keyLabel: string | null;
  /** The channel they were on last is locked to them now. */
  lockedOutOf: string | null;
}

/** Whoever has the channel first, then in the order they started. */
export function sortTalkers(talkers: readonly FloorHolder[]): FloorHolder[] {
  return [...talkers].sort((a, b) => Number(b.priority) - Number(a.priority) || a.at - b.at);
}

/** Everyone talking on the channels this member listens to, whoever started first on top. */
export function heardTalkers(
  listening: VoiceSnapshot["listening"],
  peopleOn: (channelId: string) => RadioParticipant[]
): HeardTalker[] {
  return listening
    .flatMap(({ channelId, channelName, transmitters }) =>
      transmitters.map((holder) => ({
        channelId,
        channelName,
        ...nameOf(holder, peopleOn(channelId))
      }))
    )
    .sort((a, b) => a.at - b.at);
}

export function talkView({ voice, people, heard, keyLabel, lockedOutOf }: TalkInput): TalkView {
  const shortPress = keyLabel ? `Hold ${keyLabel} to talk` : "Hold to talk";
  // With several channels in their ears, which one answers has to be said every time.
  const press =
    voice.listening.length > 0 && voice.activeChannelName
      ? `${shortPress} on ${voice.activeChannelName}`
      : shortPress;
  const say = (view: Partial<TalkView> & Pick<TalkView, "state" | "title" | "sentence">) => ({
    shortSentence: view.sentence,
    since: null,
    also: [],
    hint: press,
    shortHint: view.hint ?? shortPress,
    elsewhere: null,
    canTalk: true,
    ...view
  });

  const [other] = voice.deafened ? [] : heard;
  const sayOther = (talker: HeardTalker) => ({
    state: "talking" as const,
    title: talker.short,
    sentence: talker.callsign
      ? `${talker.name} is talking on ${talker.channelName}`
      : `Talking on ${talker.channelName}`,
    shortSentence: `On ${talker.channelName}`,
    since: talker.at,
    elsewhere: talker.channelName
  });

  if (voice.connectionState === "disconnected") {
    if (other && !voice.error) {
      return say({ ...sayOther(other), hint: "Pick a channel to talk", canTalk: false });
    }
    const locked = voice.error && lockedOutOf;
    return say({
      state: "off",
      title: locked ? "Locked" : "Not on a channel",
      sentence: locked
        ? `Only staff can use ${lockedOutOf} right now.`
        : (voice.error ??
          (voice.listening.length > 0
            ? "You're only listening. Pick a channel to talk."
            : "Pick a channel to join it.")),
      hint: "Pick a channel to talk",
      canTalk: false
    });
  }
  if (voice.connectionState === "connecting") {
    return say({
      state: "blocked",
      title: "Joining",
      sentence: "You can talk in a moment.",
      hint: "Joining",
      canTalk: false
    });
  }
  if (voice.connectionState === "reconnecting") {
    return say({
      state: "blocked",
      title: "Reconnecting",
      sentence: "You can't talk or hear this channel until it's back.",
      hint: "Reconnecting",
      canTalk: false
    });
  }

  const talkers = sortTalkers(voice.transmitters).map((holder) => nameOf(holder, people));

  if (voice.transmitting) {
    const me = voice.identity?.callsign ?? voice.identity?.name ?? "You";
    return say({
      state: "on-air",
      title: "On air",
      sentence: voice.priority ? `${me}, with priority` : me,
      shortSentence: me,
      since: voice.transmittingSince,
      also: talkers.map((talker) => talker.short),
      hint: voice.cutoffSoon ? "Finish up, you're about to be cut off" : "Release to stop",
      shortHint: voice.cutoffSoon ? "About to be cut off" : "Release to stop"
    });
  }

  const reason = whySilent(voice);

  if (talkers.length > 0) {
    const [first, ...others] = talkers;
    const wait = voice.transmitMode === "single" && !voice.priority;
    const refused = voice.floorBlockedBy !== null || voice.preemptedBy !== null;
    return say({
      state: "talking",
      title: first.short,
      sentence: first.callsign ? `${first.name} is talking` : "Talking",
      shortSentence: first.callsign ? first.name : "Talking",
      since: first.at,
      also: others.map((talker) => talker.short),
      ...(reason
        ? { hint: reason.hint, shortHint: reason.hint, canTalk: reason.canRetry }
        : voice.preemptedBy
          ? { hint: `${first.short} has priority and cut in` }
          : wait
            ? {
                hint: refused ? `Wait for ${first.short} to finish` : `${shortPress} when it's clear`,
                shortHint: `Wait, ${first.short} is talking`
              }
            : {})
    });
  }

  if (other) {
    return say({
      ...sayOther(other),
      ...(reason
        ? { hint: reason.hint, canTalk: reason.canRetry }
        : { shortHint: `Talk on ${voice.activeChannelName}` })
    });
  }

  if (reason) {
    return say({
      state: "blocked",
      title: reason.title,
      sentence: reason.sentence,
      hint: reason.hint,
      canTalk: reason.canRetry
    });
  }

  return say({
    state: "clear",
    title: "Clear",
    sentence: "Nobody is talking",
    // They kept holding while someone else finished.
    ...(voice.floorBlockedBy || voice.preemptedBy ? { hint: "Let go, then hold again" } : {})
  });
}

/** Why this member can't be heard, whoever else is talking. */
function whySilent(voice: VoiceSnapshot) {
  if (voice.mutedByStaff) {
    return {
      title: "Muted by staff",
      sentence: "You can listen, but not talk, until staff unmute you.",
      hint: "Muted by staff",
      canRetry: false
    };
  }
  if (!voice.canSpeak) {
    return {
      title: "Listen only",
      sentence: "Your ranks can listen on this channel, but not talk.",
      hint: "Listen only",
      canRetry: false
    };
  }
  if (voice.deafened) {
    return {
      title: "Sound off",
      sentence: "You turned the radio's sound off. Your microphone is off too.",
      hint: "Sound and microphone off",
      canRetry: false
    };
  }
  if (voice.muted) {
    return {
      title: "Microphone off",
      sentence: "You turned your microphone off.",
      hint: "Microphone off",
      canRetry: false
    };
  }
  if (voice.deviceMissing) {
    return {
      title: "No microphone",
      sentence: "You can listen. Plug one in or allow it for this site, then try again.",
      hint: "No microphone. Hold to try again",
      canRetry: true
    };
  }
  if (voice.stuckPttWarning) {
    return {
      title: "Cut off",
      sentence: "You were on air for 30 seconds, which is the longest one go can last.",
      hint: "Let go, then hold again",
      canRetry: true
    };
  }
  return null;
}

function nameOf(holder: FloorHolder, people: RadioParticipant[]) {
  const person = people.find((entry) => entry.membershipId === holder.membershipId);
  const name = person?.name ?? holder.displayName;
  return { callsign: person?.callsign ?? null, name, short: person?.callsign ?? name, at: holder.at };
}
