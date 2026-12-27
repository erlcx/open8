import { useState } from "react";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Form state for an editor that stays on the page. It starts from what's saved and follows it,
 * so a save made elsewhere isn't undone by the next one here, but never replaces unsaved edits.
 *
 * Set the draft to the exact values being sent when saving, or trimming leaves it dirty.
 */
export function useDraft<T extends object>(saved: T) {
  const [draft, setDraft] = useState(saved);
  const [base, setBase] = useState(saved);

  if (!same(base, saved)) {
    setBase(saved);
    if (same(draft, base)) setDraft(saved);
  }

  return {
    draft,
    edit: (change: Partial<T>) => setDraft((current) => ({ ...current, ...change })),
    dirty: !same(draft, saved)
  };
}
