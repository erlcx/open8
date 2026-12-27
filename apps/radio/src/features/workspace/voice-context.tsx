import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode
} from "react";
import { MAX_LISTENED_CHANNELS } from "@open8/types";
import { errorMessage } from "@open8/api-client";
import { useToast } from "@open8/ui";

import type { RadioChannelNode } from "../../lib/api";
import { VoiceEngine, type VoiceSnapshot } from "../../lib/voice/voice-engine";
import { getSettings, updateSettings, useRadioSettings } from "../../lib/settings";
import { formatKeyCode } from "../../lib/keys";
import { setLeft, whatTheyLeft } from "../../lib/opening";
import { isSoundBlocked, subscribeToSound, unlockSound } from "../../lib/voice/tones";
import { useDesktopBridge } from "../../lib/desktop";
import { useRadioTree } from "../../lib/radio";
import {
  useDesktopPushToTalk,
  useMuteKey,
  usePushToTalk,
  useReservedMouseButtons
} from "./push-to-talk";

interface VoiceContextValue {
  engine: VoiceEngine;
  voice: VoiceSnapshot;
  /**
   * Talk on a channel. From one they were listening to, the two swap; from any other, the
   * channel they were on is left behind.
   */
  join: (channel: RadioChannelNode) => void;
  /** Get off the radio altogether. */
  leave: () => void;
  /** Hear a channel beside the one they're on, or stop. */
  setListening: (channel: RadioChannelNode, listening: boolean) => void;
  /** Listen again to the channels from last time. */
  resumeListening: () => void;
  /** What to hold to talk, as printed on the keyboard. Null on a touch screen. */
  keyLabel: string | null;
  /** The browser wants a click before it plays anything. */
  soundBlocked: boolean;
}

const VoiceContext = createContext<VoiceContextValue | null>(null);

export function VoiceProvider({
  children
}: {
  children: ReactNode;
}) {
  const engineRef = useRef<VoiceEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new VoiceEngine();
  }
  const engine = engineRef.current;
  const settings = useRadioSettings();
  const bridge = useDesktopBridge();

  const voice = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);

  // Push local device/volume/tone settings into the engine whenever they change.
  useEffect(() => {
    void engine.applyAudioSettings({
      inputDeviceId: settings.inputDeviceId,
      outputDeviceId: settings.outputDeviceId,
      tonesEnabled: settings.tonesEnabled,
      masterVolume: settings.masterVolume,
      perUserVolume: settings.perUserVolume,
      channelVolume: settings.channelVolume
    });
  }, [engine, settings]);

  // Tear the connection down when leaving the workspace entirely.
  useEffect(() => {
    return () => {
      void engine.leave();
    };
  }, [engine]);

  // Push-to-talk. On desktop the native global hook drives it (works while Roblox is
  // focused); otherwise it only works while this page has focus.
  const globalKey = useDesktopPushToTalk(engine, bridge);
  const onAir = voice.canSpeak && voice.connectionState !== "disconnected";
  usePushToTalk(engine, settings.pttKey, onAir && !globalKey);
  // The desktop app has a mute key of its own, and one press mustn't count twice.
  useMuteKey(engine, settings.muteKey, onAir && !bridge);
  useReservedMouseButtons([globalKey, settings.pttKey, settings.muteKey]);
  const key = globalKey ?? (HAS_KEYBOARD ? settings.pttKey : null);
  const keyLabel = key && formatKeyCode(key);

  const soundBlocked = useSoundBlocked(engine, voice);
  useRememberedChannel(voice);

  const { setListening, resumeListening } = useListening(engine);
  const { toast } = useToast();

  const value = useMemo<VoiceContextValue>(
    () => ({
      engine,
      voice,
      join: (channel) => {
        const { activeChannelId, listening } = engine.getSnapshot();
        setLeft(null);
        const fresh = activeChannelId === null && listening.length === 0;
        engine
          .talkOn(channel)
          .then(() => {
            if (!fresh) rememberListening(engine);
          })
          .catch((err: unknown) =>
            toast({
              title: `Couldn't switch to ${channel.name}`,
              description: errorMessage(err),
              variant: "destructive"
            })
          );
        if (fresh) resumeListening();
      },
      leave: () => {
        setLeft("everything");
        void engine.leave();
      },
      setListening,
      resumeListening,
      keyLabel,
      soundBlocked
    }),
    [engine, voice, toast, setListening, resumeListening, keyLabel, soundBlocked]
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): VoiceContextValue {
  const value = useContext(VoiceContext);
  if (!value) {
    throw new Error("useVoice must be used within a VoiceProvider");
  }
  return value;
}

/** Everyone talking on the channel we're on, ourselves included. */
export function useTalking(): ReadonlySet<string> {
  const { voice } = useVoice();
  const { transmitters, transmitting, selfMembershipId } = voice;
  return useMemo(() => {
    const talking = new Set(transmitters.map((person) => person.membershipId));
    if (transmitting && selfMembershipId) talking.add(selfMembershipId);
    return talking;
  }, [transmitters, transmitting, selfMembershipId]);
}

function rememberListening(engine: VoiceEngine) {
  updateSettings({
    listenChannelIds: engine.getSnapshot().listening.map((channel) => channel.channelId)
  });
}

/** How far apart the connections of one person can end when they all do. */
const ALL_ENDED_MS = 1000;

/** Listening to other channels, remembered on this device until they stop it. */
function useListening(engine: VoiceEngine) {
  const { toast } = useToast();
  const channels = useRef<RadioChannelNode[]>([]);
  channels.current = useRadioTree().data?.channels ?? [];

  useEffect(() => {
    const timers = new Set<number>();
    engine.onListeningEnded(({ channelName, message, elsewhere }) => {
      // Still wanted, just not in this window.
      if (!elsewhere) rememberListening(engine);
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        // When all of the radio ended at once, the page says why.
        if (engine.getSnapshot().error) return;
        toast({ title: `Not listening to ${channelName} anymore`, description: message });
      }, ALL_ENDED_MS);
      timers.add(timer);
    });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [engine, toast]);

  const setListening = useCallback(
    (channel: RadioChannelNode, listening: boolean) => {
      if (!listening) {
        void engine.stopListening(channel.id);
      } else if (engine.getSnapshot().listening.length >= MAX_LISTENED_CHANNELS) {
        toast({
          title: `You're listening to ${MAX_LISTENED_CHANNELS} channels already`,
          description: `Stop one of them to listen to ${channel.name}.`
        });
        return;
      } else {
        if (whatTheyLeft()) setLeft("channel");
        engine.listen(channel);
      }
      rememberListening(engine);
    },
    [engine, toast]
  );

  const resumeListening = useCallback(() => {
    for (const id of getSettings().listenChannelIds) {
      const channel = channels.current.find((entry) => entry.id === id);
      if (channel?.capability.canJoin) engine.listen(channel);
    }
  }, [engine]);

  return { setListening, resumeListening };
}

const HAS_KEYBOARD =
  typeof window !== "undefined" && !window.matchMedia("(hover: none) and (pointer: coarse)").matches;

/**
 * Remember the channel for next time. Losing it for good (staff, or another window taking
 * over) counts as leaving, so a reload doesn't go straight back in.
 */
function useRememberedChannel(voice: VoiceSnapshot) {
  const { activeChannelId, connectionState } = voice;
  const stillListening = voice.listening.length > 0;
  const wasOn = useRef(false);
  useEffect(() => {
    if (activeChannelId === null) {
      if (wasOn.current) setLeft(stillListening ? "channel" : "everything");
      wasOn.current = false;
    } else if (connectionState !== "connecting" && connectionState !== "reconnecting") {
      wasOn.current = true;
      updateSettings({ lastChannelId: activeChannelId });
    }
  }, [activeChannelId, connectionState, stillListening]);
}

/**
 * Browsers don't play sound on a page nobody has clicked, and Radio joins by itself. Until
 * then this is true, and the first click or key press anywhere turns the sound on.
 */
function useSoundBlocked(engine: VoiceEngine, voice: VoiceSnapshot): boolean {
  const connected = voice.connectionState !== "disconnected" || voice.listening.length > 0;
  const tonesBlocked = useSyncExternalStore(subscribeToSound, isSoundBlocked, () => false);
  const blocked = connected && (voice.audioBlocked || tonesBlocked);

  useEffect(() => {
    if (connected) unlockSound();
  }, [connected]);

  useEffect(() => {
    if (!blocked) return;
    const unlock = () => {
      unlockSound();
      void engine.startAudio();
    };
    // Which of these counts as "the user did something" differs by browser and by touch.
    const events = ["pointerdown", "pointerup", "keydown"] as const;
    for (const event of events) window.addEventListener(event, unlock, { capture: true });
    return () => {
      for (const event of events) window.removeEventListener(event, unlock, { capture: true });
    };
  }, [engine, blocked]);

  return blocked;
}

