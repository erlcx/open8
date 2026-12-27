import { Button, cn } from "@open8/ui";

import { Slider } from "../../components/slider";
import type { RadioChannelNode } from "../../lib/api";
import { useRadioTree } from "../../lib/radio";
import { setChannelVolume, useRadioSettings } from "../../lib/settings";
import { formatElapsed, useNow } from "../../lib/time";
import type { ListenedChannel } from "../../lib/voice/voice-engine";
import { useTalk } from "./talk-context";
import { useVoice } from "./voice-context";

/** The channels they hear beside the one they talk on: who's on, how loud, swap and stop. */
export function ListeningList() {
  const { voice } = useVoice();
  const { heard } = useTalk();
  const now = useNow(heard.length > 0);
  const channels = useRadioTree().data?.channels;
  if (voice.listening.length === 0) return null;

  return (
    <section aria-labelledby="listening-title" className="shrink-0">
      <h2 id="listening-title" className="text-sm font-semibold">
        Listening
      </h2>
      <ul className="mt-1">
        {voice.listening.map((listened) => (
          <ListeningRow
            key={listened.channelId}
            listened={listened}
            channel={channels?.find((channel) => channel.id === listened.channelId)}
            now={now}
          />
        ))}
      </ul>
    </section>
  );
}

function ListeningRow({
  listened,
  channel,
  now
}: {
  listened: ListenedChannel;
  channel: RadioChannelNode | undefined;
  now: number;
}) {
  const { voice, engine, join, setListening } = useVoice();
  const { heard, view } = useTalk();
  const { channelVolume } = useRadioSettings();
  const { channelId, channelName } = listened;
  const volume = channelVolume[channelId] ?? 1;
  const talkers = heard.filter((talker) => talker.channelId === channelId);
  const onAir = view.state === "on-air";
  const muted = onAir ? "" : "text-muted-foreground";

  return (
    <li
      className={cn(
        "flex min-h-11 flex-wrap items-center gap-x-4 py-1.5 text-sm [&:not(:first-child)]:border-t",
        onAir ? "border-success-solid-foreground/30" : "border-border"
      )}
    >
      <p className="flex min-w-0 flex-1 basis-60 items-baseline gap-3">
        <span className="min-w-0 truncate font-semibold">{channelName}</span>
        {talkers.length > 0 && !voice.deafened ? (
          <span className={cn("min-w-0 truncate", !onAir && "text-success")}>
            <span className="text-callsign">{talkers.map((talker) => talker.short).join(", ")}</span>
            {" talking "}
            <span aria-hidden className="tabular-nums">
              {formatElapsed(now - talkers[0].at)}
            </span>
          </span>
        ) : (
          <span className={cn("shrink-0", muted)}>
            {listened.state === "connected"
              ? "Quiet"
              : listened.state === "connecting"
                ? "Connecting"
                : "Reconnecting"}
          </span>
        )}
      </p>
      <div className="flex items-center gap-1">
        <div className="mr-2 flex w-24">
          <Slider
            hideLabel
            label={`Volume of ${channelName}`}
            value={volume}
            onChange={(value) => setChannelVolume(channelId, value)}
          />
        </div>
        {channel?.capability.canSpeak ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-inherit"
            aria-label={`Talk on ${channelName}`}
            onClick={() => join(channel)}
          >
            Talk here
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="text-inherit"
          aria-label={`Stop listening to ${channelName}`}
          onClick={() =>
            channel ? setListening(channel, false) : void engine.stopListening(channelId)
          }
        >
          Stop
        </Button>
      </div>
    </li>
  );
}
