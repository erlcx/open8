import { useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "./alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "./alert-dialog";

export interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface ConfirmDialogProps {
  state: ConfirmDialogState | null;
  onClose: () => void;
}

/**
 * A single confirm dialog driven by external state (open when `state` is set).
 *
 * A failed confirm keeps the dialog open and shows why. The callers are usually
 * builders that live outside React (so they can't reach a toast), which previously
 * meant a delete that failed on the server closed nothing and said nothing at all.
 */
export function ConfirmDialog({ state, onClose }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A newly-opened dialog must never inherit the previous one's failure.
  useEffect(() => {
    if (state) setError(null);
  }, [state]);

  async function handleConfirm() {
    if (!state) return;
    setBusy(true);
    setError(null);
    try {
      await state.onConfirm();
      onClose();
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={Boolean(state)} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{state?.title}</AlertDialogTitle>
          <AlertDialogDescription>{state?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>That didn't go through</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            destructive={state?.destructive}
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              void handleConfirm();
            }}
          >
            {busy ? "Working…" : error ? "Try again" : state?.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Read a message off whatever the confirm threw. Kept local rather than importing
 * `@openten8/api-client` so the UI package stays free of transport dependencies; the
 * `ApiError` shape it produces is a plain `Error` with a useful `message`.
 */
function messageFor(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return "Something went wrong. Try again.";
}
