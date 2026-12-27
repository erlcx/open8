import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldControl,
  FieldLabel,
  Textarea
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api, type CallRow } from "../../lib/api";
import { useRefreshBoard } from "./use-board-actions";

interface EndCallProps {
  call: CallRow;
  onClose: () => void;
  onEnded: () => void;
}

function useEndCall(end: () => Promise<unknown>, { onClose, onEnded }: EndCallProps) {
  const refresh = useRefreshBoard();
  return useMutation({
    mutationFn: end,
    onSuccess: () => {
      refresh();
      onClose();
      onEnded();
    }
  });
}

/** The call is dealt with. Its units are free again. */
export function CloseCallDialog(props: EndCallProps) {
  const { call, onClose } = props;
  const [summary, setSummary] = useState("");
  const close = useEndCall(() => api.closeCall(call.id, summary.trim() || null), props);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            Close call #{call.callNumber}, {call.type}
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            close.mutate();
          }}
        >
          <Failure error={close.error} />
          <Field>
            <FieldLabel>How it ended</FieldLabel>
            <FieldControl>
              <Textarea
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Driver arrested, vehicle towed."
                rows={3}
                maxLength={2000}
              />
            </FieldControl>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Keep it open
            </Button>
            <Button type="submit" loading={close.isPending}>
              Close call
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The call was a mistake or never needed anyone. */
export function CancelCallDialog(props: EndCallProps) {
  const { call, onClose } = props;
  const cancel = useEndCall(() => api.cancelCall(call.id), props);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Cancel call #{call.callNumber}, {call.type}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            For a call that wasn't real or wasn't needed. Its units are free again. You can't undo this.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Failure error={cancel.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={cancel.isPending}>Keep it open</AlertDialogCancel>
          <Button variant="destructive" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel call
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Failure({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{errorMessage(error)}</AlertDescription>
    </Alert>
  );
}
