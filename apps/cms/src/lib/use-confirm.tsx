import { useCallback, useMemo, useState } from "react";
import { ConfirmDialog, type ConfirmDialogState } from "@openten8/ui";

/**
 * One confirmation dialog per page, driven by state.
 *
 * Destructive actions are scattered through row menus, drawers, and toolbars,
 * and rendering a dialog per row means a dialog per row in the DOM. Mount
 * `dialog` once and call `confirm(...)` from anywhere in the page; the shared
 * `ConfirmDialog` awaits the handler, so passing a `mutateAsync` keeps the
 * confirm button busy for the length of the request instead of letting a slow
 * delete be clicked twice.
 */
export function useConfirm() {
  const [state, setState] = useState<ConfirmDialogState | null>(null);

  const confirm = useCallback((next: ConfirmDialogState) => setState(next), []);
  const close = useCallback(() => setState(null), []);
  const dialog = useMemo(() => <ConfirmDialog state={state} onClose={close} />, [state, close]);

  return { confirm, dialog };
}
