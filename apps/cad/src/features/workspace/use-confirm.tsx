import { useCallback, useState, type ReactNode } from "react";
import { ConfirmDialog, type ConfirmDialogState } from "@openten8/ui";

/**
 * The CAD's single confirmation affordance. Destructive actions (cancelling a
 * call, forcing a unit off duty, deleting a note or a layout, voiding a record)
 * ask before they act, through one shared dialog rather than a bespoke
 * `AlertDialog` per call site.
 *
 * Render `confirmDialog` once in the component and call `confirm(...)` from the
 * action — the dialog is driven entirely by that state, so it works from inside
 * dropdown/context menus that unmount their own trigger on select.
 */
export function useConfirm(): {
  confirm: (state: ConfirmDialogState) => void;
  confirmDialog: ReactNode;
} {
  const [state, setState] = useState<ConfirmDialogState | null>(null);
  const confirm = useCallback((next: ConfirmDialogState) => setState(next), []);
  return {
    confirm,
    confirmDialog: <ConfirmDialog state={state} onClose={() => setState(null)} />
  };
}
