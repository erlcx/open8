import { useState } from "react";
import { radioTransmitModeLabels } from "@open8/types";
import {
  Button,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  Switch,
  cn
} from "@open8/ui";

import { Slider } from "../../components/slider";
import { getDesktopBridge } from "../../lib/desktop";
import { updateSettings, useRadioSettings } from "../../lib/settings";
import { formatElapsed, useNow } from "../../lib/time";
import { AudioSettingsDialog } from "./audio-settings-dialog";
import { useCompactWindow } from "./desktop-bridge";
import { PanicButton, TalkButton } from "./hold";
import { ListeningList } from "./listening";
import { useTalk } from "./talk-context";
import { useVoice } from "./voice-context";

/**
 * The channel they're on, read from across the room: who is talking, or that they are
 * themselves, or why they can't.
 */
export function TalkPanel({ onShowChannels }: { onShowChannels: () => void }) {
  const { voice, leave, engine } = useVoice();
  const { channel, view } = useTalk();
  const onAir = view.state === "on-air";
  const connected = voice.connectionState !== "disconnected";
  const name = channel?.name ?? voice.activeChannelName;

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col gap-4 overflow-y-auto px-4 py-4 md:px-7 md:py-5",
        onAir && "bg-success-solid text-success-solid-foreground"
      )}
    >
      <header className="flex shrink-0 items-center gap-2">
        <Button variant="secondary" size="sm" className="md:hidden" onClick={onShowChannels}>
          Channels
        </Button>
        <div className="flex min-w-0 flex-1 items-baseline gap-x-3 max-md:flex-col">
          <h1 className="max-w-full truncate text-lg font-bold leading-6">{name ?? "Radio"}</h1>
          {connected ? (
            <p className={cn("truncate text-sm", !onAir && "text-muted-foreground")}>
              {radioTransmitModeLabels[voice.transmitMode]}
              {voice.poorConnection ? ". Your connection is poor" : ""}
            </p>
          ) : null}
        </div>
        <SoundMenu />
        {connected || voice.listening.length > 0 ? (
          <Button variant="secondary" size="sm" onClick={leave}>
            {connected ? "Leave" : "Stop listening"}
          </Button>
        ) : null}
      </header>

      <TalkArea />

      {view.state === "blocked" && voice.canSpeak && (voice.deafened || voice.muted) ? (
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => (voice.deafened ? engine.setDeafened(false) : engine.setMuted(false))}
        >
          {voice.deafened ? "Turn sound on" : "Turn microphone on"}
        </Button>
      ) : null}

      <ListeningList />
      <TabNotice />
      {connected ? (
        <div data-bottom-bar className="flex shrink-0 gap-3">
          <TalkButton />
          <PanicButton />
        </div>
      ) : null}
    </div>
  );
}

function TalkArea() {
  const { view, before, people, listeners } = useTalk();
  const { voice, soundBlocked } = useVoice();
  const now = useNow(view.since !== null || before.length > 0);
  const quiet = view.state === "clear" || view.state === "off";
  const muted = view.state === "on-air" ? "" : "text-muted-foreground";

  return (
    <div className="my-auto min-w-0 py-4">
      <div role="status">
        <p
          className={cn(
            "break-words font-display font-bold",
            (view.state === "talking" && !view.elsewhere) || view.state === "on-air"
              ? "text-[64px] leading-[66px]"
              : "text-4xl leading-tight",
            quiet && "text-muted-foreground"
          )}
        >
          {view.title}
        </p>
        <p className="mt-1 text-lg">
          {view.sentence}
          {view.since === null ? null : (
            <span aria-hidden className={cn("ml-2 tabular-nums", muted)}>
              {formatElapsed(now - view.since)}
            </span>
          )}
        </p>
        {view.also.length > 0 ? (
          <p className="mt-1">
            Also talking <span className="text-callsign ml-1">{view.also.join(", ")}</span>
          </p>
        ) : null}
      </div>

      {soundBlocked ? (
        <p className="mt-4 font-semibold text-warning">
          Your browser keeps this page silent until you click it. Click anywhere to hear the radio.
        </p>
      ) : null}

      <dl className={cn("mt-5 space-y-1.5 text-sm", muted)}>
        {before.length > 0 ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <dt>Before that</dt>
            {before.slice(0, 3).map((entry) => (
              <dd key={entry.membershipId}>
                <span className="text-callsign">{entry.label}</span>{" "}
                <span className="tabular-nums">{formatElapsed(now - entry.endedAt)} ago</span>
              </dd>
            ))}
          </div>
        ) : null}
        {people.length > 0 ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <dt>On channel</dt>
            {people.map((person) => (
              <dd key={person.membershipId}>
                <span className="text-callsign">{person.callsign ?? person.name}</span>
                {person.membershipId === voice.selfMembershipId ? " you" : null}
              </dd>
            ))}
          </div>
        ) : null}
        {listeners.length > 0 ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <dt>Only listening</dt>
            {listeners.map((person) => (
              <dd key={person.membershipId}>
                <span className="text-callsign">{person.callsign ?? person.name}</span>
              </dd>
            ))}
          </div>
        ) : null}
      </dl>
    </div>
  );
}

/** Volume, microphone and the rest of what's set once and left alone. */
function SoundMenu() {
  const { voice, engine } = useVoice();
  const settings = useRadioSettings();
  const compactWindow = useCompactWindow();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const connected = voice.connectionState !== "disconnected";

  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className="text-inherit">
            {voice.deafened ? "Sound off" : voice.muted ? "Microphone off" : "Sound"}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 space-y-3 p-4 text-sm">
          <Slider
            label="Volume"
            valueLabel={`${Math.round(settings.masterVolume * 100)}%`}
            value={settings.masterVolume}
            onChange={(value) => updateSettings({ masterVolume: value })}
          />
          {connected && voice.canSpeak ? (
            <label className="flex items-center justify-between gap-4">
              Microphone
              <Switch checked={!voice.muted} onCheckedChange={(on) => engine.setMuted(!on)} />
            </label>
          ) : null}
          {connected || voice.listening.length > 0 ? (
            <label className="flex items-center justify-between gap-4">
              Hear the radio
              <Switch checked={!voice.deafened} onCheckedChange={(on) => engine.setDeafened(!on)} />
            </label>
          ) : null}
          {compactWindow ? (
            <label className="flex items-center justify-between gap-4">
              <span>
                Small window over the game
                <span className="block text-[13px] text-muted-foreground">
                  A game in exclusive fullscreen hides it. Play borderless or in a window.
                </span>
              </span>
              <Switch checked={compactWindow.open} onCheckedChange={compactWindow.setOpen} />
            </label>
          ) : null}
          <PopoverClose asChild>
            <Button variant="secondary" size="sm" className="w-full" onClick={() => setSettingsOpen(true)}>
              Audio settings
            </Button>
          </PopoverClose>
        </PopoverContent>
      </Popover>
      <AudioSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}

/** The first thing a player trips over in a browser, said once. */
function TabNotice() {
  const { dismissedTabNotice } = useRadioSettings();
  const { voice, keyLabel } = useVoice();
  if (dismissedTabNotice || !keyLabel || !voice.canSpeak || getDesktopBridge()) return null;
  return (
    <div className="flex shrink-0 items-center gap-3 text-sm">
      <p className="min-w-0 flex-1">
        Push to talk needs this tab in front. The desktop app works while you play.
      </p>
      <Button
        variant="ghost"
        size="sm"
        className="text-inherit"
        onClick={() => updateSettings({ dismissedTabNotice: true })}
      >
        Got it
      </Button>
    </div>
  );
}
