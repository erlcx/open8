import { useRef } from "react";
import { cn } from "@open8/ui";

/**
 * The line between two parts of the board. Drag it, or focus it and use the arrow keys;
 * a double click or Home puts it back.
 */
export function Divider({
  label,
  orientation,
  value,
  min,
  max,
  measure,
  onChange,
  onReset
}: {
  label: string;
  /** The way the line runs. */
  orientation: "vertical" | "horizontal";
  /** Where it sits, in percent from the left or the top. */
  value: number;
  min: number;
  max: number;
  /** The box it divides. */
  measure: () => DOMRect | undefined;
  onChange: (value: number) => void;
  onReset: () => void;
}) {
  const vertical = orientation === "vertical";
  const dragging = useRef(false);
  const change = (next: number) => onChange(Math.min(max, Math.max(min, Math.round(next * 10) / 10)));

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      className={cn(
        "group relative z-10 shrink-0 touch-none bg-border outline-none",
        vertical ? "w-px cursor-col-resize" : "h-px cursor-row-resize"
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
      }}
      onPointerMove={(event) => {
        const box = dragging.current ? measure() : undefined;
        if (!box) return;
        change(
          vertical
            ? ((event.clientX - box.left) / box.width) * 100
            : ((event.clientY - box.top) / box.height) * 100
        );
      }}
      onLostPointerCapture={() => {
        dragging.current = false;
      }}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const back = vertical ? "ArrowLeft" : "ArrowUp";
        const forward = vertical ? "ArrowRight" : "ArrowDown";
        if (event.key === back) change(value - 2);
        else if (event.key === forward) change(value + 2);
        else if (event.key === "Home") onReset();
        else return;
        event.preventDefault();
      }}
    >
      {/* Wide enough to grab, and visible while it's in use. */}
      <span
        aria-hidden
        className={cn(
          "absolute transition-colors group-hover:bg-ring/60 group-focus-visible:bg-ring group-active:bg-ring",
          vertical ? "inset-y-0 -left-1 w-[3px] translate-x-[3px]" : "inset-x-0 -top-1 h-[3px] translate-y-[3px]"
        )}
      />
      <span aria-hidden className={cn("absolute", vertical ? "inset-y-0 -left-1.5 w-3" : "inset-x-0 -top-1.5 h-3")} />
    </div>
  );
}
