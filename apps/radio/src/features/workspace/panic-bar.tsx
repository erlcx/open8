import { useEffect } from "react";
import type { PanicAlert } from "@open8/types";
import { Button, cn } from "@open8/ui";

import { useRadioTree } from "../../lib/radio";
import { useRadioSettings } from "../../lib/settings";
import { PANIC_TONE_EVERY_MS, panicRings } from "../../lib/panic";
import { formatElapsed, useNow } from "../../lib/time";
import { playPanicTone } from "../../lib/voice/tones";
import { usePresence } from "./presence-context";
import { usePanicActions } from "./use-panic-actions";
import { useVoice } from "./voice-context";

/** What this member may do about a panic. The API decides again. */
export function usePanicRights() {
  const viewer = useRadioTree().data?.viewer;
  const staff = Boolean(viewer?.canManage || viewer?.canModerate);
  return (panic: PanicAlert) => {
    const mine = panic.membershipId === viewer?.membershipId;
    return {
      mine,
      canAnswer: staff && !mine && panic.acknowledgedAt === null,
      canClear: staff || mine
    };
  };
}

/** Repeats the alarm while someone on a channel they hear needs help and nobody has answered. */
export function PanicAlarm() {
  const { panics } = usePresence();
  const { voice, engine } = useVoice();
  const { masterVolume } = useRadioSettings();
  const membershipId = useRadioTree().data?.viewer.membershipId;
  const rings =
    membershipId !== undefined &&
    panicRings(panics, {
      membershipId,
      channelIds: [
        ...(voice.activeChannelId ? [voice.activeChannelId] : []),
        ...voice.listening.map((channel) => channel.channelId)
      ],
      deafened: voice.deafened
    });

  useEffect(() => {
    engine.setNeedHelp(new Set(panics.map((panic) => panic.membershipId)));
  }, [engine, panics]);

  useEffect(() => {
    if (!rings) return;
    playPanicTone(masterVolume);
    const timer = setInterval(() => playPanicTone(masterVolume), PANIC_TONE_EVERY_MS);
    return () => clearInterval(timer);
  }, [rings, masterVolume]);

  return null;
}

/** Everyone calling for help, on whatever channel. */
export function PanicBars({ compact }: { compact?: boolean }) {
  const { panics } = usePresence();
  const now = useNow(panics.length > 0);
  if (panics.length === 0) return null;
  // The small view has room for the one that matters most: the first without an answer.
  const shown = compact
    ? [panics.find((panic) => panic.acknowledgedAt === null) ?? panics[0]]
    : panics;

  return (
    <div role="alert" className="shrink-0">
      {shown.map((panic) => (
        <PanicRow key={panic.id} panic={panic} now={now} compact={compact} />
      ))}
    </div>
  );
}

function PanicRow({
  panic,
  now,
  compact
}: {
  panic: PanicAlert;
  now: number;
  compact?: boolean;
}) {
  const { answer, clear } = usePanicActions();
  const { mine, canAnswer, canClear } = usePanicRights()(panic);
  const answeredBy = panic.acknowledgedAt ? (panic.acknowledgedByName ?? "Someone") : null;
  const who = panic.callsign ?? panic.name;
  const button = "h-8 bg-background/25 px-3 hover:bg-background/40";

  return (
    <div
      className={cn(
        "flex items-center gap-x-3 bg-destructive-solid text-destructive-foreground",
        compact ? "h-10 pl-4 pr-1.5 text-sm" : "min-h-12 px-4 py-2 md:px-7"
      )}
    >
      <p className="flex min-w-0 flex-1 items-baseline gap-x-3 truncate max-md:flex-wrap">
        {mine ? (
          <span className="truncate font-semibold">
            {answeredBy ? `${answeredBy} has it` : "You called for help"}
          </span>
        ) : (
          <>
            <span className={cn("text-callsign shrink-0", !compact && "text-lg")}>{who}</span>
            <span className="truncate font-semibold">
              {answeredBy
                ? `${answeredBy} has it`
                : compact
                  ? "Panic"
                  : panic.callsign
                    ? `${panic.name} needs help`
                    : "needs help"}
            </span>
          </>
        )}
        {compact ? null : <span className="truncate">{panic.channelName ?? "Not on the radio"}</span>}
        <span className="tabular-nums" aria-hidden>
          {formatElapsed(now - Date.parse(panic.raisedAt))}
        </span>
      </p>
      <div className="flex shrink-0 gap-1.5">
        {canAnswer ? (
          <Button variant="ghost" className={cn(button, "text-destructive-foreground")} onClick={() => answer(panic.id)}>
            Answer
          </Button>
        ) : null}
        {canClear && !(compact && canAnswer) ? (
          <Button variant="ghost" className={cn(button, "text-destructive-foreground")} onClick={() => clear(panic.id)}>
            Clear
          </Button>
        ) : null}
      </div>
    </div>
  );
}
