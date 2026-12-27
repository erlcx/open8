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
  FieldLabel,
  Input,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";

import { useCreateDataset } from "../../lib/datasets";
import { errorMessage } from "@open8/api-client";

/** Makes a list of the community's own. The penal code and 10-codes are already there. */
export function DatasetFormDialog() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const create = useCreateDataset();

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  function reset() {
    setName("");
    setDescription("");
    setNameError(undefined);
    create.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setNameError("Enter a name.");
      return;
    }
    setNameError(undefined);

    create.mutate(
      { kind: "custom", name: trimmed, description: description.trim() || null },
      {
        onSuccess: (dataset) => {
          toast({ title: `Created ${dataset.name}`, variant: "success" });
          handleOpenChange(false);
          navigate(`/settings/lists/${dataset.slug}?tab=fields`);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          New list
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>New list</DialogTitle>
              <DialogDescription>Something to pick from on a form, or to look up. Next you choose what each entry holds.</DialogDescription>
            </DialogHeader>

            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create the list</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field required error={nameError}>
              <FieldLabel>Name</FieldLabel>
              <FieldControl>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Impound lots"
                  autoFocus
                  maxLength={120}
                  required
                />
              </FieldControl>
            </Field>

            <Field>
              <FieldLabel>Description</FieldLabel>
              <FieldControl>
                <Textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={2}
                  maxLength={1000}
                  placeholder="Where vehicles are towed to."
                />
              </FieldControl>
            </Field>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={create.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending}>
                Create list
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
