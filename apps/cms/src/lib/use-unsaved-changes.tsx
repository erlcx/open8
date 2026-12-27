import { useEffect } from "react";
import { useBlocker } from "react-router-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@open8/ui";

/** Every editor on the page with unsaved changes. The router allows one blocker, so they share it. */
const dirtyEditors = new Set<symbol>();

/**
 * Navigation options for leaving after a save or delete. The form still counts as edited then,
 * because what it compares against hasn't been refetched.
 */
export const alreadySaved = { state: { saved: true } };

/** Asks before the page is left, reloaded or closed while an editor holds unsaved changes. */
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const editor = Symbol();
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    dirtyEditors.add(editor);
    window.addEventListener("beforeunload", handler);
    return () => {
      dirtyEditors.delete(editor);
      window.removeEventListener("beforeunload", handler);
    };
  }, [dirty]);
}

/** The question itself. Mounted once, around every page. */
export function UnsavedChangesPrompt() {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation, historyAction }) =>
      dirtyEditors.size > 0 &&
      currentLocation.pathname !== nextLocation.pathname &&
      // History entries keep their state, so going back to one proves nothing.
      (historyAction === "POP" || !nextLocation.state?.saved)
  );

  return (
    <AlertDialog
      open={blocker.state === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes haven't been saved yet. Leaving this page discards them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => blocker.reset?.()}>Keep editing</AlertDialogCancel>
          <AlertDialogAction destructive onClick={() => blocker.proceed?.()}>
            Discard changes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
