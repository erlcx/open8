import { useState, type FormEvent, type ReactNode } from "react";
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

/**
 * A dialog with a form in it. Clicking beside it never closes it, and Escape only while
 * nothing has been typed, so a report isn't lost to a stray click.
 */
export function FormDialog({
  open,
  onClose,
  title,
  children
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      {open ? <Content title={title}>{children}</Content> : null}
    </Dialog>
  );
}

function Content({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [typed, setTyped] = useState(false);
  return (
    <DialogContent
      aria-describedby={undefined}
      className="max-w-[min(32rem,calc(100vw-1rem))] p-5 sm:p-6"
      onChangeCapture={() => setTyped(true)}
      onInteractOutside={(event) => event.preventDefault()}
      onEscapeKeyDown={(event) => (typed ? event.preventDefault() : undefined)}
    >
      <DialogHeader>
        <DialogTitle className="break-words">{title}</DialogTitle>
      </DialogHeader>
      {children}
    </DialogContent>
  );
}

/**
 * The form itself, for inside a {@link FormDialog}. The buttons stay in view however long it
 * is, with whatever went wrong right above them.
 */
export function DialogForm({
  children,
  submitLabel,
  canSubmit,
  pending,
  error,
  onSubmit,
  onCancel
}: {
  children: ReactNode;
  submitLabel: string;
  canSubmit: boolean;
  pending: boolean;
  error: unknown;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        // A dialog opened from a form is still inside it as far as React is concerned.
        event.stopPropagation();
        if (canSubmit && !pending) onSubmit();
      }}
    >
      <div className="space-y-4">{children}</div>
      <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 mt-5 space-y-3 bg-popover px-5 py-4 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(error)}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" loading={pending} disabled={!canSubmit}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}
