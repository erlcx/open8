import { useId } from "react";

interface SliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Rendered to the right of the label, e.g. "80%". */
  valueLabel?: string;
  /** Hide the label row and expose it to assistive tech only. */
  hideLabel?: boolean;
  disabled?: boolean;
}

/**
 * The volume control used everywhere in Radio. A native range input carries the
 * keyboard and screen-reader behaviour for free; this only supplies the token-based
 * track/thumb styling (see `radio-slider` in `index.css`) and the label row, so the
 * master volume, per-user volume, and the settings dialog all look and behave alike.
 */
export function Slider({
  label,
  value,
  onChange,
  min = 0,
  max = 1,
  step = 0.05,
  valueLabel,
  hideLabel,
  disabled
}: SliderProps) {
  const id = useId();
  return (
    <div className="w-full">
      {hideLabel ? null : (
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <label htmlFor={id} className="text-label">
            {label}
          </label>
          {valueLabel ? (
            <span className="text-xs tabular-nums text-muted-foreground">{valueLabel}</span>
          ) : null}
        </div>
      )}
      <input
        id={id}
        type="range"
        className="radio-slider"
        aria-label={hideLabel ? label : undefined}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}
