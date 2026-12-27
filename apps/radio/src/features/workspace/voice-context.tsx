import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from "react";

import { VoiceEngine, type VoiceSnapshot } from "../../lib/voice/voice-engine";
import { updateSettings, useRadioSettings } from "../../lib/settings";
import { formatKeyCode } from "../../lib/keys";
import { setLeft } from "../../lib/opening";
import { isSoundBlocked, subscribeToSound, unlockSound } from "../../lib/voice/tones";
import { useDesktopBridge, type Open8Bridge } from "../../lib/desktop";

interface VoiceContextValue {
  engine: VoiceEngine;
  voice: VoiceSnapshot;
  /** Join a channel, leaving the one they're on. */
  join: (channel: { id: string; name: string }) => void;
  leave: () => void;
  /** The key that talks, as printed on the keyboard. Null on a touch screen. */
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
      perUserVolume: settings.perUserVolume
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
  const keyLabel = globalKey || !HAS_KEYBOARD ? globalKey : formatKeyCode(settings.pttKey);

  const soundBlocked = useSoundBlocked(engine, voice);
  useRememberedChannel(voice);

  const value = useMemo<VoiceContextValue>(
    () => ({
      engine,
      voice,
      join: (channel) => {
        setLeft(false);
        void engine.connect(channel.id, channel.name);
      },
      leave: () => {
        setLeft(true);
        void engine.leave();
      },
      keyLabel,
      soundBlocked
    }),
    [engine, voice, keyLabel, soundBlocked]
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

const HAS_KEYBOARD =
  typeof window !== "undefined" && !window.matchMedia("(hover: none) and (pointer: coarse)").matches;

/**
 * Remember the channel for next time. Losing it for good (staff, or another window taking
 * over) counts as leaving, so a reload doesn't go straight back in.
 */
function useRememberedChannel(voice: VoiceSnapshot) {
  const { activeChannelId, connectionState } = voice;
  const wasOn = useRef(false);
  useEffect(() => {
    if (activeChannelId === null) {
      if (wasOn.current) setLeft(true);
      wasOn.current = false;
    } else if (connectionState !== "connecting" && connectionState !== "reconnecting") {
      wasOn.current = true;
      updateSettings({ lastChannelId: activeChannelId });
    }
  }, [activeChannelId, connectionState]);
}

/**
 * Browsers don't play sound on a page nobody has clicked, and Radio joins by itself. Until
 * then this is true, and the first click or key press anywhere turns the sound on.
 */
function useSoundBlocked(engine: VoiceEngine, voice: VoiceSnapshot): boolean {
  const connected = voice.connectionState !== "disconnected";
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

/**
 * Whether this keydown belongs to whatever has focus. Typing always does. Space also works
 * the focused button for keyboard users, but not one that only has focus from being clicked.
 */
function isTakenByFocus(event: KeyboardEvent): boolean {
  const { target } = event;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.matches("input, textarea, select")) return true;
  return (
    (event.code === "Space" || event.code === "Enter") &&
    target.matches(":focus-visible") &&
    target.closest("button, a, summary, [role]") !== null
  );
}

/** Hold-to-talk on the configured key while this page has focus. */
function usePushToTalk(engine: VoiceEngine, pttKey: string, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== pttKey || isTakenByFocus(event)) return;
      // Space would otherwise scroll the page, or press the button that was clicked last.
      event.preventDefault();
      if (!event.repeat) engine.setPttActive(true);
    };
    const release = () => engine.setPttActive(false);
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== pttKey) return;
      // Firefox presses the focused button on keyup.
      if (!isTakenByFocus(event)) event.preventDefault();
      release();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    // The keyup goes elsewhere once the page isn't in front, so the key would "stick".
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
      release();
    };
  }, [engine, pttKey, enabled]);
}

/**
 * Push-to-talk from the desktop shell's native keyboard hook. Returns the key it's
 * listening for; while it isn't, the page's own key does the job.
 */
function useDesktopPushToTalk(engine: VoiceEngine, bridge: Open8Bridge | null) {
  const [key, setKey] = useState<string | null>(null);
  useEffect(
    () => bridge?.onPushToTalk?.(({ pressed }) => engine.setPttActive(pressed)),
    [engine, bridge]
  );
  useEffect(() => bridge?.onGlobalPttChange?.(setKey), [bridge]);
  return key && formatKeyCode(key);
}
