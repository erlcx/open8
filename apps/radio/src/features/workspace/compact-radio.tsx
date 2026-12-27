import { cn } from "@open8/ui";

import { formatElapsed, useNow } from "../../lib/time";
import { PanicButton, TalkButton } from "./hold";
import { PanicBars } from "./panic-bar";
import { useTalk } from "./talk-context";
import { useVoice } from "./voice-context";

/** The radio as a small window in the corner of the screen. */
export function CompactRadio({ onShowChannels }: { onShowChannels: () => void }) {
  const { voice, soundBlocked } = useVoice();
  const { channel, people, elsewhere, view } = useTalk();
  const now = useNow(view.since !== null);
  const onAir = view.state === "on-air";
  const connected = voice.connectionState !== "disconnected";

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col",
        onAir ? "bg-success-solid text-success-solid-foreground" : "bg-background"
      )}
    >
      <PanicBars compact />
      <button
        type="button"
        onClick={onShowChannels}
        className="peer flex h-10 shrink-0 items-center gap-3 px-4 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [[role=alert]+&]:[@media(max-height:199px)]:hidden"
      >
        <span className="min-w-0 flex-1 truncate font-semibold">
          {channel?.name ?? voice.activeChannelName ?? "Channels"}
        </span>
        {elsewhere ? (
          <span
            className={cn(
              "min-w-0 truncate text-[13px]",
              !onAir && (elsewhere.talking ? "font-semibold text-success" : "text-muted-foreground")
            )}
          >
            {elsewhere.text}
          </span>
        ) : null}
        {connected ? (
          <span className={cn("tabular-nums", !onAir && "text-muted-foreground")}>
            {people.length}
            <span className="sr-only"> on this channel</span>
          </span>
        ) : (
          <span className="text-muted-foreground">Pick one</span>
        )}
      </button>

      <div role="status" className="flex min-h-0 flex-1 flex-col justify-center overflow-hidden px-4 pb-2">
        <p
          className={cn(
            "truncate font-display font-bold",
            view.state === "talking" || onAir ? "text-[32px] leading-9" : "text-xl leading-7",
            (view.state === "clear" || view.state === "off") && "text-muted-foreground"
          )}
        >
          {view.title}
        </p>
        <p className={cn("truncate text-sm", !onAir && "text-muted-foreground")}>
          {soundBlocked ? "Click anywhere to hear the radio" : view.shortSentence}
          {view.since !== null && !soundBlocked ? (
            <span aria-hidden className="tabular-nums">, {formatElapsed(now - view.since)}</span>
          ) : null}
        </p>
      </div>

      {connected ? (
        <div data-bottom-bar className="flex shrink-0">
          <TalkButton compact />
          <PanicButton compact />
        </div>
      ) : null}
    </div>
  );
}
