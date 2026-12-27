import { useState } from "react";
import { useNavigate } from "react-router-dom";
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
  Input,
  Stack
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

interface NewPostDialogProps {
  noun: "document" | "announcement";
  /** The page that lists them. */
  listPath: string;
  /** An example title. */
  placeholder: string;
  create: UseMutationResult<{ slug: string }, Error, { title: string }>;
}

/** Starts a draft and opens it for writing. */
export function NewPostDialog({ noun, listPath, placeholder, create }: NewPostDialogProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [tooShort, setTooShort] = useState(false);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) return;
    setTitle("");
    setTooShort(false);
    create.reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    setTooShort(trimmed.length < 2);
    if (trimmed.length < 2) return;
    create.mutate(
      { title: trimmed },
      { onSuccess: ({ slug }) => navigate(`${listPath}/${slug}?tab=edit`) }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>New {noun}</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>New {noun}</DialogTitle>
              <DialogDescription>Only staff can see it until you publish it.</DialogDescription>
            </DialogHeader>
            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create the {noun}</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}
            <Field required error={tooShort ? "Enter a title." : undefined}>
              <FieldLabel>Title</FieldLabel>
              <FieldControl>
                <Input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder={placeholder}
                  autoFocus
                  maxLength={200}
                  required
                />
              </FieldControl>
            </Field>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={create.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending}>
                Start writing
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
