import { useEffect, useRef, useState } from "react";

import { getDesktopBridge, type RadioDesktopState } from "../../lib/desktop";
import { usePanicRights } from "./panic-bar";
import { usePresence } from "./presence-context";
import { useTalk } from "./talk-context";
import { usePanicActions } from "./use-panic-actions";
import { useVoice } from "./voice-context";

const IDLE: RadioDesktopState = {
  connectionState: "disconnected",
  connected: false,
  channelId: null,
  channelName: null,
  canSpeak: false,
  transmitting: false,
  muted: false,
  deafened: false,
  people: 0,
  elsewhere: null,
  talk: { state: "off", title: "", detail: "", elsewhere: null, since: null, hint: "", canTalk: false },
  panics: []
};

/**
 * Tells the desktop shell what this renderer, the only one with a voice connection, is
 * doing: for its status strip, the tray and the small window over the game. And does what
 * they ask. In a browser there's no bridge and this does nothing.
 */
export function DesktopIntegration() {
  const { voice, engine, leave } = useVoice();
  const { view, people, elsewhere } = useTalk();
  const { panics } = usePresence();
  const rightsOver = usePanicRights();
  const { raise, answer, clear } = usePanicActions();
  const bridge = getDesktopBridge();

  const lastReport = useRef("");
  useEffect(() => {
    const report = bridge?.reportRadioState;
    if (!report) return;
    const onChannel = voice.connectionState !== "disconnected";
    const onlyListening = !onChannel && voice.listening.length > 0;
    const state: RadioDesktopState = {
      connectionState: onlyListening ? "connected" : voice.connectionState,
      connected: onChannel || onlyListening,
      channelId: voice.activeChannelId,
      channelName: voice.activeChannelName,
      canSpeak: voice.canSpeak,
      transmitting: voice.transmitting,
      muted: voice.muted,
      deafened: voice.deafened,
      people: people.length,
      elsewhere,
      talk: {
        state: view.state,
        title: view.title,
        detail: view.shortSentence,
        elsewhere: view.elsewhere,
        since: view.since,
        hint: view.shortHint,
        canTalk: view.canTalk
      },
      panics: panics.map((panic) => ({
        id: panic.id,
        who: panic.callsign ?? panic.name,
        name: panic.name,
        channelName: panic.channelName,
        raisedAt: panic.raisedAt,
        answeredBy: panic.acknowledgedAt ? (panic.acknowledgedByName ?? "Someone") : null,
        ...rightsOver(panic)
      }))
    };
    const serialized = JSON.stringify(state);
    if (serialized === lastReport.current) return;
    lastReport.current = serialized;
    report(state);
  });

  // Nothing is connected any more once this goes away.
  useEffect(() => {
    return () => {
      lastReport.current = "";
      bridge?.reportRadioState?.(IDLE);
    };
  }, [bridge]);

  useEffect(
    () =>
      bridge?.onRadioCommand?.((command) => {
        switch (command.type) {
          case "toggle-mute":
            return engine.toggleMute();
          case "toggle-deafen":
            return engine.toggleDeafen();
          case "set-muted":
            return engine.setMuted(command.value);
          case "set-deafened":
            return engine.setDeafened(command.value);
          case "leave":
            return leave();
          case "talk":
            return engine.setPttActive(command.value);
          case "panic":
            return raise();
          case "answer-panic":
            return answer(command.id);
          case "clear-panic":
            return clear(command.id);
        }
      }),
    [bridge, engine, leave, raise, answer, clear]
  );

  return null;
}

/** The desktop app's small window over the game, or null in a browser. */
export function useCompactWindow() {
  const bridge = getDesktopBridge();
  const [open, setOpen] = useState(false);
  useEffect(() => bridge?.onCompactWindowChange?.(setOpen), [bridge]);
  const set = bridge?.setCompactWindow;
  return set ? { open, setOpen: set } : null;
}
