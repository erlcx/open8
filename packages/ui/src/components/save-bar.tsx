import { Button } from "./button";

export interface SaveBarProps {
  /** Whether anything differs from what's saved. The bar is only there when it does. */
  dirty: boolean;
  saving?: boolean;
  onDiscard: () => void;
  /** Leave out inside a `<form>`: the button submits it. */
  onSave?: () => void;
  /** Why it can't be saved as it is. */
  problem?: string | null;
}

/** The one way to save a page of settings: appears at the bottom once something changed. */
export function SaveBar({ dirty, saving = false, onDiscard, onSave, problem }: SaveBarProps) {
  if (!dirty) return null;
  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      data-save-bar
      className="sticky bottom-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-popover py-3 pl-5 pr-3 shadow-lg"
    >
      <p className="min-w-0 flex-1 text-sm">
        {problem ? <span className="text-destructive">{problem}</span> : "You have unsaved changes"}
      </p>
      <Button type="button" variant="ghost" onClick={onDiscard} disabled={saving}>
        Discard
      </Button>
      <Button type={onSave ? "button" : "submit"} onClick={onSave} loading={saving} disabled={Boolean(problem)}>
        Save changes
      </Button>
    </div>
  );
}
