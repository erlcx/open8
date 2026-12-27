import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { RadioParticipant } from "@open8/types";

import { useRadioTree } from "../../lib/radio";
import { useRadioSettings } from "../../lib/settings";
import type { RadioChannelNode } from "../../lib/api";
import type { FloorHolder } from "../../lib/voice/floor";
import { logStopped, type TalkLogEntry } from "../../lib/voice/talk-log";
import { heardTalkers, talkView, type HeardTalker, type TalkView } from "../../lib/voice/talk-view";
import type { VoiceSnapshot } from "../../lib/voice/voice-engine";
import { usePresence } from "./presence-context";
import { useVoice } from "./voice-context";

interface TalkContextValue {
  /** The channel they're on, or are joining. */
  channel: RadioChannelNode | null;
  /** Everyone on it. */
  people: RadioParticipant[];
  /** Who only listens to it. */
  listeners: RadioParticipant[];
  /** Who is talking on the other channels they hear. */
  heard: HeardTalker[];
  /** What there's room to say about those other channels in a small window. */
  elsewhere: ElsewhereNote | null;
  view: TalkView;
  /** Who talked before, latest first, without whoever is talking now. */
  before: TalkLogEntry[];
}

interface ElsewhereNote {
  text: string;
  talking: boolean;
}

const TalkContext = createContext<TalkContextValue | null>(null);
const NOBODY: RadioParticipant[] = [];

/** Puts the voice connection and the list of people together into what the screen says. */
export function TalkProvider({ children }: { children: ReactNode }) {
  const { voice, keyLabel } = useVoice();
  const { byChannel, listenersByChannel } = usePresence();
  const tree = useRadioTree().data;
  const { lastChannelId } = useRadioSettings();

  const find = (id: string | null) => tree?.channels.find((entry) => entry.id === id) ?? null;
  const channel = find(voice.activeChannelId);
  const last = find(lastChannelId);
  const people = (voice.activeChannelId && byChannel.get(voice.activeChannelId)) || NOBODY;
  const listeners =
    (voice.activeChannelId && listenersByChannel.get(voice.activeChannelId)) || NOBODY;
  const heard = heardTalkers(voice.listening, (id) => byChannel.get(id) ?? NOBODY);
  const lockedOutOf = last?.capability.lockedOut ? last.name : null;

  const view = talkView({ voice, people, heard, keyLabel, lockedOutOf });
  const log = useTalkLog(people);
  const before = log.filter(
    (entry) =>
      !voice.transmitters.some((holder) => holder.membershipId === entry.membershipId) &&
      !(voice.transmitting && entry.membershipId === voice.selfMembershipId)
  );

  return (
    <TalkContext.Provider value={{ channel, people, listeners, heard, elsewhere: elsewhereNote(voice, heard, view), view, before }}>
      {children}
    </TalkContext.Provider>
  );
}

/** Whoever talks on another channel, unless the big words say that already. */
function elsewhereNote(
  { listening, deafened }: VoiceSnapshot,
  [talker]: HeardTalker[],
  view: TalkView
): ElsewhereNote | null {
  if (listening.length === 0 || view.elsewhere) return null;
  if (talker && !deafened) {
    return { text: `${talker.short} on ${talker.channelName}`, talking: true };
  }
  return { text: `Hearing ${listening.length} more`, talking: false };
}

export function useTalk(): TalkContextValue {
  const value = useContext(TalkContext);
  if (!value) throw new Error("useTalk must be used within a TalkProvider");
  return value;
}

/** Who has talked on this channel since joining it. */
function useTalkLog(people: RadioParticipant[]): TalkLogEntry[] {
  const { voice, engine } = useVoice();
  const [log, setLog] = useState<TalkLogEntry[]>([]);
  const latestPeople = useRef(people);
  latestPeople.current = people;

  useEffect(() => {
    setLog([]);
    let before: FloorHolder[] = [];
    // Straight from the engine: a short "copy" can start and stop between two renders.
    const unsubscribe = engine.subscribe(() => {
      const now = engine.getSnapshot();
      const after = [...now.transmitters];
      if (now.transmitting && now.selfMembershipId && now.identity) {
        after.push({
          membershipId: now.selfMembershipId,
          displayName: now.identity.callsign ?? now.identity.name,
          priority: now.priority,
          at: now.transmittingSince ?? 0
        });
      }
      const stoppedBefore = before;
      before = after;
      setLog((entries) =>
        logStopped(
          entries,
          stoppedBefore,
          after,
          (holder) =>
            latestPeople.current.find((person) => person.membershipId === holder.membershipId)
              ?.callsign ?? holder.displayName,
          Date.now()
        )
      );
    });
    return () => void unsubscribe();
  }, [engine, voice.activeChannelId]);

  return log;
}
