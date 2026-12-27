import { useEffect, useRef, useState } from "react";
import { cn } from "@open8/ui";

const HOLD_MS = 1_000;

/**
 * A button that only acts after being held for a second, by mouse, touch, or with Space or
 * Enter. It fills up meanwhile; letting go early does nothing.
 */
export function HoldButton({
  label,
  holdingLabel,
  onHeld,
  disabled,
  className
}: {
  label: string;
  holdingLabel: string;
  onHeld: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);

  const start = () => {
    if (disabled || timer.current !== null) return;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      stop();
      onHeld();
    }, HOLD_MS);
  };
  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  const isHoldKey = (key: string) => key === " " || key === "Enter";

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => {
        if (event.button === 0) start();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        if (!isHoldKey(event.key)) return;
        event.preventDefault();
        if (!event.repeat) start();
      }}
      onKeyUp={(event) => (isHoldKey(event.key) ? stop() : undefined)}
      onBlur={stop}
      // A long press on a phone would open the browser's own menu.
      onContextMenu={(event) => event.preventDefault()}
      className={cn(
        "relative touch-none select-none overflow-hidden rounded bg-destructive-solid font-semibold text-destructive-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50",
        className
      )}
    >
      <span
        aria-hidden
        className="absolute inset-0 origin-left bg-foreground/35"
        style={{
          transform: `scaleX(${holding ? 1 : 0})`,
          transition: holding ? `transform ${HOLD_MS}ms linear` : "none"
        }}
      />
      <span className="relative">{holding ? holdingLabel : label}</span>
    </button>
  );
}
