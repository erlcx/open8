import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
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
  FieldDescription,
  FieldLabel,
  Input,
  Stack,
  Textarea,
  useToast
} from "@openten8/ui";

import { useCreateDocument } from "../../lib/documents";
import { errorMessage } from "@openten8/api-client";

interface DocumentCreateDialogProps {}

/**
 * Create a document as a draft (visible only to staff), then write its body and
 * set its audience on the detail page.
 */
export function DocumentCreateDialog({}: DocumentCreateDialogProps) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const create = useCreateDocument();

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  function reset() {
    setTitle("");
    setSummary("");
    setError(undefined);
    create.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length < 2) {
      setError("Enter a document title.");
      return;
    }
    setError(undefined);

    create.mutate(
      { title: trimmed, summary: summary.trim() || null },
      {
        onSuccess: (document) => {
          toast({ title: `Created ${document.title}`, variant: "success" });
          handleOpenChange(false);
          navigate(`/documents/${document.slug}`);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden />
          New document
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>New document</DialogTitle>
              <DialogDescription>It starts as a draft only your staff can see.</DialogDescription>
            </DialogHeader>

            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create document</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field required error={error}>
              <FieldLabel>Title</FieldLabel>
              <FieldControl>
                <Input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Patrol policy"
                  autoFocus
                  maxLength={200}
                  required
                />
              </FieldControl>
            </Field>

            <Field>
              <FieldLabel>Summary</FieldLabel>
              <FieldControl>
                <Textarea
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder="Conduct expected of officers on patrol."
                />
              </FieldControl>
              <FieldDescription>A short line shown in the documents list.</FieldDescription>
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
                Create document
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
