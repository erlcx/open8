import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@open8/ui";

import { usePresence } from "./presence-context";
import { useTalk } from "./talk-context";
import { usePanicActions } from "./use-panic-actions";
import { useVoice } from "./voice-context";

/** How long the panic button has to be held, so nobody sets it off by brushing past it. */
const PANIC_HOLD_MS = 1_000;

/**
 * Handlers for a button that does something for as long as it's held: with a mouse, a
 * finger, or Space and Enter while it's focused.
 */
function useHold(onChange: (held: boolean) => void) {
  const held = useRef(false);
  const latest = useRef(onChange);
  latest.current = onChange;

  const set = useCallback((next: boolean) => {
    if (held.current === next) return;
    held.current = next;
    latest.current(next);
  }, []);
  const release = useCallback(() => set(false), [set]);

  // A button that goes away can't be let go of.
  useEffect(() => release, [release]);

  return {
    onPointerDown: (event: React.PointerEvent) => {
      if (event.button !== 0) return;
      // Keeps hearing about this finger wherever it slides to.
      event.currentTarget.setPointerCapture(event.pointerId);
      set(true);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    // A click would leave the focus here, and Space is what most people talk with.
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.code !== "Space" && event.code !== "Enter") return;
      event.preventDefault();
      if (!event.repeat) set(true);
    },
    onKeyUp: (event: React.KeyboardEvent) => {
      if (event.code === "Space" || event.code === "Enter") release();
    },
    onBlur: release
  };
}

/** The big button to hold to talk. It says what holding it does right now. */
export function TalkButton({ compact }: { compact?: boolean }) {
  const { engine } = useVoice();
  const { view } = useTalk();
  const hold = useHold((held) => engine.setPttActive(held));
  const onAir = view.state === "on-air";

  return (
    <button
      type="button"
      {...hold}
      // Not `disabled`: a button that turns off while it's held never hears the release.
      aria-disabled={!view.canTalk}
      aria-pressed={onAir}
      className={cn(
        "min-w-0 flex-1 touch-none select-none font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        compact ? "h-11 truncate px-4 text-left text-sm" : "h-14 rounded-lg px-4 text-[15px] max-md:h-20",
        onAir
          ? "bg-background/30 text-success-solid-foreground"
          : cn("bg-secondary", view.canTalk ? "hover:bg-accent" : "text-muted-foreground")
      )}
    >
      {compact ? view.shortHint : view.hint}
    </button>
  );
}

/** Calls for help after a second. */
export function PanicButton({ compact }: { compact?: boolean }) {
  const { voice } = useVoice();
  const { panics } = usePresence();
  const { raise } = usePanicActions();
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hold = useHold((held) => {
    setHolding(held);
    if (timer.current) clearTimeout(timer.current);
    timer.current = held
      ? setTimeout(() => {
          setHolding(false);
          raise();
        }, PANIC_HOLD_MS)
      : null;
  });

  const sent = panics.some((panic) => panic.membershipId === voice.selfMembershipId);
  if (voice.connectionState === "disconnected" || sent) return null;

  return (
    <button
      type="button"
      {...hold}
      aria-label="Hold for panic"
      className={cn(
        "relative shrink-0 touch-none select-none overflow-hidden bg-destructive-solid font-semibold text-destructive-foreground outline-none hover:bg-destructive-solid/90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        compact ? "h-11 w-20 text-sm" : "h-14 w-40 rounded-lg text-[15px] max-md:h-20 max-md:w-32"
      )}
    >
      <span
        aria-hidden
        className="absolute inset-0 origin-left bg-background/40"
        style={{
          transform: `scaleX(${holding ? 1 : 0})`,
          transition: holding ? `transform ${PANIC_HOLD_MS}ms linear` : "none"
        }}
      />
      <span className="relative">
        {holding ? "Keep holding" : compact ? "Panic" : "Hold for panic"}
      </span>
    </button>
  );
}
