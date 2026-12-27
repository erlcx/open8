import { useState, type ReactNode } from "react";
import type { UseMutationResult } from "@tanstack/react-query";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldControl,
  FieldLabel,
  Textarea
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

/** A decision that comes with some words. */
export function TextDialog({
  trigger,
  title,
  description,
  label,
  placeholder,
  maxLength,
  required = false,
  mutation,
  problem,
  submit
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  label: string;
  placeholder: string;
  maxLength: number;
  required?: boolean;
  mutation: UseMutationResult<unknown, Error, string>;
  /** Heading above the error when it fails. */
  problem: string;
  submit: string;
}) {
  const [open, setOpenState] = useState(false);
  const [text, setText] = useState("");

  function setOpen(next: boolean) {
    setOpenState(next);
    if (next) return;
    setText("");
    mutation.reset();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate(text.trim(), { onSuccess: () => setOpen(false) });
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {mutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>{problem}</AlertTitle>
              <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
            </Alert>
          ) : null}
          <Field required={required}>
            <FieldLabel>{label}</FieldLabel>
            <FieldControl>
              <Textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={4}
                maxLength={maxLength}
                placeholder={placeholder}
                autoFocus
                required={required}
              />
            </FieldControl>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending} disabled={required && !text.trim()}>
              {submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
