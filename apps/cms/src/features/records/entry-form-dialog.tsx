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
} from "@openten8/ui";

import type { DatasetEntry, FieldDefinition } from "../../lib/api";
import { useCreateDatasetEntry, useUpdateDatasetEntry } from "../../lib/datasets";
import { errorMessage } from "@openten8/api-client";
import { FieldValueForm, type FieldValues } from "./field-value-form";

interface EntryFormDialogProps {
  datasetRef: string;
  fields: FieldDefinition[];
  /** When provided, edits this entry instead of creating one. */
  entry?: DatasetEntry;
  trigger?: React.ReactNode;
}

export function EntryFormDialog({ datasetRef, fields, entry, trigger }: EntryFormDialogProps) {
  const isEdit = Boolean(entry);
  const { toast } = useToast();
  const create = useCreateDatasetEntry(datasetRef);
  const update = useUpdateDatasetEntry(datasetRef);
  const mutation = isEdit ? update : create;

  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<FieldValues>(entry?.values ?? {});

  function reset() {
    setValues(entry?.values ?? {});
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isEdit && entry) {
      update.mutate(
        { entryId: entry.id, values },
        {
          onSuccess: () => {
            toast({ title: "Entry updated", variant: "success" });
            handleOpenChange(false);
          }
        }
      );
    } else {
      create.mutate(values, {
        onSuccess: () => {
          toast({ title: "Entry added", variant: "success" });
          handleOpenChange(false);
        }
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            Add entry
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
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
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending}>
                {isEdit ? "Save changes" : "Add entry"}
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
