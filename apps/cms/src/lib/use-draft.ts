import { useState } from "react";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Form state for an editor that stays on the page. It starts from what's saved and follows it,
 * so a save made elsewhere isn't undone by the next one here, but never replaces unsaved edits:
 * only the fields that haven't been touched change.
 *
 * Set the draft to the exact values being sent when saving, or trimming leaves it dirty.
 */
export function useDraft<T extends object>(saved: T) {
  const [draft, setDraft] = useState(saved);
  const [base, setBase] = useState(saved);

  if (!same(base, saved)) {
    setBase(saved);
    const edited = Object.entries(draft).filter(([key, value]) => !same(value, base[key as keyof T]));
    setDraft({ ...saved, ...Object.fromEntries(edited) });
  }

  return {
    draft,
    edit: (change: Partial<T>) => setDraft((current) => ({ ...current, ...change })),
    /** Back to what's saved. */
    discard: () => setDraft(saved),
    dirty: !same(draft, saved)
  };
}
