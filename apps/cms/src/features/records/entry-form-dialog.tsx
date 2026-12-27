import { useState } from "react";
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
  Stack,
  useToast
} from "@open8/ui";

import type { DatasetEntry, FieldDefinition } from "../../lib/api";
import { useCreateDatasetEntry, useUpdateDatasetEntry } from "../../lib/datasets";
import { errorMessage } from "@open8/api-client";
import { FieldValueForm, type FieldValues } from "./field-value-form";

interface EntryFormDialogProps {
  datasetRef: string;
  fields: FieldDefinition[];
  /** When provided, edits this entry instead of creating one. */
  entry?: DatasetEntry;
  trigger?: React.ReactNode;
}

export function EntryFormDialog({ trigger, ...form }: EntryFormDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            Add entry
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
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
  onClose
}: Omit<EntryFormDialogProps, "trigger"> & { onClose: () => void }) {
  const isEdit = Boolean(entry);
  const { toast } = useToast();
  const create = useCreateDatasetEntry(datasetRef);
  const update = useUpdateDatasetEntry(datasetRef);
  const mutation = isEdit ? update : create;

  const [values, setValues] = useState<FieldValues>(entry?.values ?? {});

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isEdit && entry) {
      update.mutate(
        { entryId: entry.id, values },
        {
          onSuccess: () => {
            toast({ title: "Entry updated", variant: "success" });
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
          <DialogTitle>{isEdit ? "Edit entry" : "Add an entry"}</DialogTitle>
          <DialogDescription>Filled in against this dataset's fields.</DialogDescription>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save entry</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <FieldValueForm fields={fields} values={values} onChange={setValues} />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {isEdit ? "Save changes" : "Add entry"}
          </Button>
        </DialogFooter>
      </Stack>
    </form>
  );
}
