import { useState } from "react";
import { useNavigate } from "react-router-dom";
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
} from "@open8/ui";

import { useCreateAnnouncement } from "../../lib/announcements";
import { errorMessage } from "@open8/api-client";

/** Starts a draft and opens it for writing. */
export function AnnouncementCreateDialog() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const create = useCreateAnnouncement();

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
      setError("Enter a title.");
      return;
    }
    setError(undefined);

    create.mutate(
      { title: trimmed, summary: summary.trim() || null },
      {
        onSuccess: (announcement) => {
          toast({ title: `Created ${announcement.title}`, variant: "success" });
          handleOpenChange(false);
          navigate(`/announcements/${announcement.slug}`);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          New announcement
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>New announcement</DialogTitle>
              <DialogDescription>It starts as a draft that only staff see.</DialogDescription>
            </DialogHeader>

            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create the announcement</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field required error={error}>
              <FieldLabel>Title</FieldLabel>
              <FieldControl>
                <Input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Server maintenance this weekend"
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
                  placeholder="The server will be down Saturday from 2 to 4 pm ET."
                />
              </FieldControl>
              <FieldDescription>One line, shown in the list.</FieldDescription>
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
                Create announcement
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
