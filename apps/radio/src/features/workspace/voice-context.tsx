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
import { useRadioSettings } from "../../lib/settings";
import { useDesktopBridge, type Open8Bridge } from "../../lib/desktop";

interface VoiceContextValue {
  engine: VoiceEngine;
  voice: VoiceSnapshot;
  /** Join a channel by id (mints a fresh token, then connects LiveKit). */
  join: (channelId: string, channelName: string) => void;
  leave: () => void;
  /** The desktop's system-wide key is in charge of push-to-talk, not the one set here. */
  globalPtt: boolean;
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
  const globalPtt = useDesktopPushToTalk(engine, bridge);
  const onAir = voice.canSpeak && voice.connectionState !== "disconnected";
  usePushToTalk(engine, settings.pttKey, onAir && !globalPtt);

  const value = useMemo<VoiceContextValue>(
    () => ({
      engine,
      voice,
      join: (channelId, channelName) => void engine.connect(channelId, channelName),
      leave: () => void engine.leave(),
      globalPtt
    }),
    [engine, voice, globalPtt]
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
  const { speaking, transmitters, transmitting, selfMembershipId } = voice;
  return useMemo(() => {
    const talking = new Set([...speaking, ...transmitters.map((person) => person.membershipId)]);
    if (transmitting && selfMembershipId) talking.add(selfMembershipId);
    return talking;
  }, [speaking, transmitters, transmitting, selfMembershipId]);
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
 * Push-to-talk from the desktop shell's native keyboard hook. Returns whether the hook is
 * listening; while it isn't, the page's own key does the job.
 */
function useDesktopPushToTalk(engine: VoiceEngine, bridge: Open8Bridge | null) {
  const [active, setActive] = useState(false);
  useEffect(
    () => bridge?.onPushToTalk?.(({ pressed }) => engine.setPttActive(pressed)),
    [engine, bridge]
  );
  useEffect(() => bridge?.onGlobalPttChange?.(setActive), [bridge]);
  return active;
}
