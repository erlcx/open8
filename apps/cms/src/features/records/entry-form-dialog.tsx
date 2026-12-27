import { useState } from "react";
import { Pencil } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  IconButton,
  Stack,
  useToast
} from "@open8/ui";

import type { DatasetEntry, FieldDefinition } from "../../lib/api";
import { useCreateDatasetEntry, useDeleteDatasetEntry, useUpdateDatasetEntry } from "../../lib/datasets";
import { useConfirm } from "../../lib/use-confirm";
import { errorMessage } from "@open8/api-client";
import { FieldValueForm, type FieldValues } from "./field-value-form";

interface EntryFormDialogProps {
  datasetRef: string;
  fields: FieldDefinition[];
  /** When provided, edits this entry instead of creating one. */
  entry?: DatasetEntry;
  /** What that entry is called. */
  name?: string;
}

export function EntryFormDialog(form: EntryFormDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {form.entry ? (
          <IconButton size="sm" label={`Edit ${form.name}`}>
            <Pencil aria-hidden />
          </IconButton>
        ) : (
          <Button>Add entry</Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <EntryForm {...form} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so every opening starts from the saved values. */
function EntryForm({
  datasetRef,
  fields,
  entry,
  name,
  onClose
}: EntryFormDialogProps & { onClose: () => void }) {
  const isEdit = Boolean(entry);
  const { toast } = useToast();
  const create = useCreateDatasetEntry(datasetRef);
  const update = useUpdateDatasetEntry(datasetRef);
  const remove = useDeleteDatasetEntry(datasetRef);
  const { confirm, dialog } = useConfirm();
  const mutation = isEdit ? update : create;

  const [values, setValues] = useState<FieldValues>(entry?.values ?? {});

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isEdit && entry) {
      update.mutate(
        { entryId: entry.id, values },
        {
          onSuccess: () => {
            toast({ title: "Entry saved", variant: "success" });
            onClose();
          }
        }
      );
    } else {
      create.mutate(values, {
        onSuccess: () => {
          toast({ title: "Entry added", variant: "success" });
          onClose();
        }
      });
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit ${name}` : "Add entry"}</DialogTitle>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save the entry</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <FieldValueForm fields={fields} values={values} onChange={setValues} />

        <DialogFooter>
          {entry ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive sm:mr-auto"
              disabled={mutation.isPending}
              onClick={() =>
                confirm({
                  title: `Delete ${name}?`,
                  description: "Records keep what was filled in from it.",
                  confirmLabel: "Delete entry",
                  destructive: true,
                  // Errors propagate: the question stays open and reports them.
                  onConfirm: async () => {
                    await remove.mutateAsync(entry.id);
                    toast({ title: `Deleted ${name}`, variant: "success" });
                    onClose();
                  }
                })
              }
            >
              Delete entry
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {isEdit ? "Save changes" : "Add entry"}
          </Button>
        </DialogFooter>
      </Stack>
      {dialog}
    </form>
  );
}
