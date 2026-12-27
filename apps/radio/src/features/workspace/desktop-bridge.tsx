import { useEffect, useRef } from "react";

import { getDesktopBridge, type RadioDesktopState } from "../../lib/desktop";
import { useVoice } from "./voice-context";

/**
 * Desktop-only glue mounted inside the Radio workspace. It:
 *  - reports the single voice connection's state to the shell (status strip + tray), and
 *  - applies mute/deafen/leave commands the shell/tray send back.
 *
 * Entirely desktop-optional: without `window.openten8` every hook is a no-op and the web
 * app behaves identically.
 */
export function DesktopIntegration() {
  const { voice, engine, leave } = useVoice();

  const bridge = getDesktopBridge();
  const connected = voice.connectionState !== "disconnected";

  // From the token mint rather than the presence map, so the shell shows it the moment
  // the connection is up instead of waiting on a LiveKit webhook round-trip (and still
  // shows it if presence is down).
  const callsign = voice.identity?.displayName ?? null;

  // --- report voice state → shell ---------------------------------------
  const lastReport = useRef<string>("");
  useEffect(() => {
    const report = bridge?.reportRadioState;
    if (!report) return;
    const state: RadioDesktopState = {
      connectionState: voice.connectionState,
      connected,
      channelId: voice.activeChannelId,
      channelName: voice.activeChannelName,
      callsign,
      canSpeak: voice.canSpeak,
      transmitting: voice.transmitting,
      muted: voice.muted,
      deafened: voice.deafened
    };
    const serialized = JSON.stringify(state);
    if (serialized === lastReport.current) return;
    lastReport.current = serialized;
    report(state);
  }, [
    bridge,
    voice.connectionState,
    voice.activeChannelId,
    voice.activeChannelName,
    voice.canSpeak,
    voice.transmitting,
    voice.muted,
    voice.deafened,
    voice.selfMembershipId,
    connected,
    callsign
  ]);

  // Clear the strip when the workspace unmounts.
  useEffect(() => {
    const report = bridge?.reportRadioState;
    return () => {
      report?.({
        connectionState: "disconnected",
        connected: false,
        channelId: null,
        channelName: null,
        callsign: null,
        canSpeak: false,
        transmitting: false,
        muted: false,
        deafened: false
      });
    };
  }, [bridge]);

  // --- shell/tray commands → this renderer ------------------------------
  useEffect(() => {
    const subscribe = bridge?.onRadioCommand;
    if (!subscribe) return;
    return subscribe((command) => {
      switch (command.type) {
        case "toggle-mute":
          engine.toggleMute();
          break;
        case "toggle-deafen":
          engine.toggleDeafen();
          break;
        case "set-muted":
          engine.setMuted(command.value);
          break;
        case "set-deafened":
          engine.setDeafened(command.value);
          break;
        case "leave":
          leave();
          break;
      }
    });
  }, [bridge, engine, leave]);

  return null;
}
