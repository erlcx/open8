import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@open8/ui";

import type { CompactBridge } from "../preload/compact";
import { IDLE_RADIO_STATE, type RadioBridgeState, type RadioPanic } from "../shared/contract";

declare global {
  interface Window {
    compact: CompactBridge;
  }
}

const PANIC_HOLD_MS = 1_000;

/**
 * Who's talking, over the game. A picture of the Radio view: it holds no connection of its
 * own, and what's pressed here happens there.
 */
export function CompactRadio() {
  const radio = useRadioState();
  const { talk } = radio;
  const onAir = talk.state === "on-air";
  const loud = onAir || talk.state === "talking";
  const panic = radio.panics.find((entry) => entry.answeredBy === null) ?? radio.panics[0];
  const now = useNow(talk.since !== null || panic !== undefined);

  return (
    <div
      className={cn(
        "group flex h-full select-none flex-col",
        onAir ? "bg-success-solid text-success-solid-foreground" : "bg-background text-foreground"
      )}
    >
      {panic ? (
        <PanicStrip panic={panic} now={now} />
      ) : (
        <div className="app-region-drag flex h-10 shrink-0 items-center gap-2 pl-4 pr-2 text-sm">
          <span className="min-w-0 flex-1 truncate font-semibold">{radio.channelName ?? "Radio"}</span>
          {radio.elsewhere ? (
            <span
              className={cn(
                "min-w-0 truncate text-[13px]",
                !onAir && (radio.elsewhere.talking ? "font-semibold text-success" : "text-muted-foreground")
              )}
            >
              {radio.elsewhere.text}
            </span>
          ) : null}
          <button
            type="button"
            className="app-region-none rounded px-1.5 py-1 text-[13px] opacity-0 hover:bg-foreground/10 group-hover:opacity-100"
            onClick={() => window.compact.openRadio()}
          >
            Open
          </button>
          <button
            type="button"
            aria-label="Close"
            className="app-region-none rounded p-1 opacity-0 hover:bg-foreground/10 group-hover:opacity-100"
            onClick={() => window.compact.close()}
          >
            <X className="size-4" aria-hidden />
          </button>
          {radio.channelId ? <span className="px-1.5 tabular-nums">{radio.people}</span> : null}
        </div>
      )}

      <div className="app-region-drag flex min-h-0 flex-1 flex-col justify-center px-4 pb-2">
        <p
          className={cn(
            "truncate font-display font-bold",
            loud ? "text-[32px] leading-9" : "text-xl leading-7",
            (talk.state === "clear" || talk.state === "off") && "text-muted-foreground"
          )}
        >
          {talk.title}
        </p>
        <p className={cn("truncate text-sm", !onAir && "text-muted-foreground")}>
          {talk.detail}
          {talk.since === null ? null : (
            <span className="tabular-nums">, {formatElapsed(now - talk.since)}</span>
          )}
        </p>
      </div>

      {radio.channelId ? (
        <div className="flex h-11 shrink-0 text-sm font-semibold">
          <Holdable
            onHold={(value) => window.compact.send({ type: "talk", value })}
            className={cn(
              "min-w-0 flex-1 truncate px-4 text-left",
              onAir ? "bg-background/30" : "bg-secondary",
              !talk.canTalk && "text-muted-foreground"
            )}
          >
            {talk.hint}
          </Holdable>
          {radio.panics.some((entry) => entry.mine) ? null : <PanicButton />}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => window.compact.openRadio()}
          className="h-11 shrink-0 bg-secondary px-4 text-left text-sm font-semibold hover:bg-accent"
        >
          Open Radio
        </button>
      )}
    </div>
  );
}

function PanicStrip({ panic, now }: { panic: RadioPanic; now: number }) {
  const button = "app-region-none h-7 rounded bg-background/30 px-3 text-[13px] font-semibold hover:bg-background/50";
  return (
    <div
      role="alert"
      className="app-region-drag flex h-10 shrink-0 items-center gap-2.5 bg-destructive-solid pl-4 pr-2 text-sm text-destructive-foreground"
    >
      <p className="flex min-w-0 flex-1 gap-2.5">
        {panic.mine ? null : <span className="text-callsign shrink-0">{panic.who}</span>}
        <span className="truncate font-semibold">
          {panic.answeredBy ? `${panic.answeredBy} has it` : panic.mine ? "You called for help" : "Panic"}
        </span>
        <span className="tabular-nums">{formatElapsed(now - Date.parse(panic.raisedAt))}</span>
      </p>
      {panic.canAnswer ? (
        <button
          type="button"
          className={button}
          onClick={() => window.compact.send({ type: "answer-panic", id: panic.id })}
        >
          Answer
        </button>
      ) : panic.canClear ? (
        <button
          type="button"
          className={button}
          onClick={() => window.compact.send({ type: "clear-panic", id: panic.id })}
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}

/** Has to be held for a second, so a stray click in a chase doesn't call everyone. */
function PanicButton() {
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    if (!holding) return;
    const timer = setTimeout(() => {
      window.compact.send({ type: "panic" });
      setHolding(false);
    }, PANIC_HOLD_MS);
    return () => clearTimeout(timer);
  }, [holding]);

  return (
    <Holdable
      onHold={setHolding}
      label="Hold for panic"
      className="relative w-20 shrink-0 overflow-hidden bg-destructive-solid text-destructive-foreground"
    >
      <span
        aria-hidden
        className="absolute inset-0 origin-left bg-background/40"
        style={{
          transform: `scaleX(${holding ? 1 : 0})`,
          transition: holding ? `transform ${PANIC_HOLD_MS}ms linear` : "none"
        }}
      />
      <span className="relative">{holding ? "Hold" : "Panic"}</span>
    </Holdable>
  );
}

/** Mouse only: this window never has the keyboard. */
function Holdable({
  onHold,
  label,
  className,
  children
}: {
  onHold: (held: boolean) => void;
  label?: string;
  className: string;
  children: React.ReactNode;
}) {
  const held = useRef(false);
  const set = (next: boolean) => {
    if (held.current === next) return;
    held.current = next;
    onHold(next);
  };
  return (
    <button
      type="button"
      aria-label={label}
      className={cn("touch-none outline-none", className)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
    >
      {children}
    </button>
  );
}

function useRadioState(): RadioBridgeState {
  const [state, setState] = useState(IDLE_RADIO_STATE);
  useEffect(() => {
    void window.compact.getState().then(setState);
    return window.compact.onState(setState);
  }, []);
  return state;
}

function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
