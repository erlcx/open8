import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode
} from "react";

import { VoiceEngine, type VoiceSnapshot } from "../../lib/voice/voice-engine";
import { useRadioSettings } from "../../lib/settings";
import { useDesktopBridge } from "../../lib/desktop";

interface VoiceContextValue {
  engine: VoiceEngine;
  voice: VoiceSnapshot;
  /** Join a channel by id (mints a fresh token, then connects LiveKit). */
  join: (channelId: string, channelName: string) => void;
  leave: () => void;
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
  // focused); in the browser we scope it to window focus and ignore typing.
  usePushToTalk(engine, settings.pttKey, Boolean(bridge?.onPushToTalk), voice.canSpeak && voice.connectionState !== "disconnected");
  useDesktopPushToTalk(engine, bridge?.onPushToTalk);

  const value = useMemo<VoiceContextValue>(
    () => ({
      engine,
      voice,
      join: (channelId, channelName) => void engine.connect(channelId, channelName),
      leave: () => void engine.leave()
    }),
    [engine, voice]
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

/** Whether a keyboard event originates from a text-entry context we must not hijack. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

/** Browser-focus-scoped hold-to-talk on the configured key. Disabled on desktop. */
function usePushToTalk(engine: VoiceEngine, pttKey: string, desktopOwnsPtt: boolean, enabled: boolean) {
  useEffect(() => {
    if (desktopOwnsPtt || !enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== pttKey || event.repeat) return;
      if (isTypingTarget(event.target)) return;
      // Space would otherwise scroll the page while held.
      event.preventDefault();
      engine.setPttActive(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== pttKey) return;
      engine.setPttActive(false);
    };
    // Releasing focus must drop transmission so the key never "sticks".
    const onBlur = () => engine.setPttActive(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      engine.setPttActive(false);
    };
  }, [engine, pttKey, desktopOwnsPtt, enabled]);
}

/** Global push-to-talk delivered by the desktop shell's native keyboard hook. */
function useDesktopPushToTalk(
  engine: VoiceEngine,
  onPushToTalk: ((handler: (event: { pressed: boolean }) => void) => () => void) | undefined
) {
  useEffect(() => {
    if (!onPushToTalk) return;
    return onPushToTalk(({ pressed }) => engine.setPttActive(pressed));
  }, [engine, onPushToTalk]);
}
